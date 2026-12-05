// [TEST-4.2] The in-process background work, with its dependencies replaced:
// - the email outbox with a stub transport (AUTH_DFA 4.6): sending, retries with
//   backoff (fake Date), permanent failures, batches, two flushers at once, the poller;
// - the reservations sweeper (CART_DFA) on a fake setInterval, and its outage logging.
//
// The stub transport must be in place before the email module loads: outbox.service.js
// destructures createTransport at require time, and vi.mock can't intercept require().
// A plain replacement rather than vi.spyOn, so vi.restoreAllMocks() leaves it in place.
const transports = require("../../src/modules/email/transports");

const send = vi.fn();
transports.createTransport = () => ({ name: "stub", send });

const { ConnectionError } = require("sequelize");

const { cartConfig } = require("../../src/config/cart");
const { env } = require("../../src/config/env");
const { EmailOutbox, Reservation, sequelize } = require("../../src/models");
const { enqueueEmail, flushOutbox, startOutboxPoller, stopOutboxPoller } = require("../../src/modules/email");
const { startSweeper, stopSweeper, sweep } = require("../../src/modules/reservations/reservations.sweeper");
const { logger } = require("../../src/shared/logger");
const { createProduct, createUser, expire, hold, reload } = require("../factories");
const { resetDatabase } = require("../helpers/db");

const MINUTE = 60 * 1000;
const outage = () => new ConnectionError(new Error("connect ECONNREFUSED 127.0.0.1:5432"));

// Waits on real time (setTimeout is never faked here) for something a timer started.
async function until(check, what) {
  for (let i = 0; i < 200; i += 1) {
    if (await check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

const queue = (overrides = {}) =>
  EmailOutbox.create({ toEmail: "ana@example.com", template: "welcome", data: { name: "Ana" }, ...overrides });

describe("Background jobs [TEST-4.2]", () => {
  beforeEach(async () => {
    await resetDatabase();
    send.mockReset();
    send.mockImplementation(async ({ outboxId }) => ({ messageId: `msg-${outboxId}` }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe("email outbox", () => {
    it("sends a due email through the transport, marks it sent and wipes the one-time link", async () => {
      const row = await enqueueEmail({
        to: "ana@example.com",
        template: "verify-email",
        data: { name: "Ana", url: "http://localhost:3000/verify-email?token=secret" },
      });

      expect(await flushOutbox()).to.deep.equal({ sent: 1, failed: 0 });

      expect(send).toHaveBeenCalledOnce();
      const message = send.mock.calls[0][0];
      expect(message).to.include({ to: "ana@example.com", from: env.email.from, template: "verify-email" });
      expect(message.outboxId).to.equal(String(row.id));
      expect(message.text).to.include("verify-email?token=secret");
      expect(message.html).to.be.a("string");

      const sent = await EmailOutbox.findByPk(row.id);
      expect(sent).to.include({ status: "sent", provider: "stub", providerMessageId: `msg-${row.id}`, lastError: null });
      expect(sent.sentAt).to.be.instanceOf(Date);
      expect(sent.data).to.deep.equal({ name: "Ana" });
    });

    it("a new email is due by the database's clock, even when the API's clock runs ahead (fake Date)", async () => {
      // The API host's clock a minute ahead of Postgres. The row used to get the API's time
      // as next_attempt_at, which the claim (now() in SQL) saw as a minute in the future.
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(Date.now() + MINUTE) });
      await enqueueEmail({ to: "ana@example.com", template: "welcome", data: { name: "Ana" } });

      expect(await flushOutbox()).to.deep.equal({ sent: 1, failed: 0 });
    });

    it("a failure goes back to pending with 1, 2, 4 minutes between attempts (fake Date)", async () => {
      const now = new Date();
      vi.useFakeTimers({ toFake: ["Date"], now });
      send.mockRejectedValue(new Error("421 try again later"));
      const row = await queue();

      expect(await flushOutbox()).to.deep.equal({ sent: 0, failed: 1 });
      let retry = await EmailOutbox.findByPk(row.id);
      expect(retry).to.include({ status: "pending", attempts: 1, lastError: "421 try again later" });
      expect(retry.nextAttemptAt.getTime()).to.equal(now.getTime() + MINUTE);

      // Not due yet: the next flush leaves it alone.
      await flushOutbox();
      expect(send).toHaveBeenCalledOnce();

      for (const [attempts, wait] of [
        [2, 2 * MINUTE],
        [3, 4 * MINUTE],
      ]) {
        await EmailOutbox.update({ nextAttemptAt: new Date(0) }, { where: { id: row.id } });
        await flushOutbox();
        retry = await EmailOutbox.findByPk(row.id);
        expect(retry.attempts).to.equal(attempts);
        expect(retry.nextAttemptAt.getTime()).to.equal(now.getTime() + wait);
      }
    });

    it("a permanent error fails the row at once; anything else gives up after 5 attempts", async () => {
      send.mockRejectedValueOnce(Object.assign(new Error("550 no such mailbox"), { permanent: true }));
      const permanent = await queue();
      await flushOutbox();
      expect(await EmailOutbox.findByPk(permanent.id)).to.include({ status: "failed", attempts: 1 });

      send.mockRejectedValueOnce(new Error("timeout"));
      const tired = await queue({ attempts: 4 });
      await flushOutbox();
      expect(await EmailOutbox.findByPk(tired.id)).to.include({ status: "failed", attempts: 5 });
    });

    it("a failed row loses its one-time link; a row that will retry keeps it", async () => {
      const data = { name: "Ana", url: "http://localhost:3000/reset-password?token=secret" };
      send.mockRejectedValueOnce(Object.assign(new Error("550 no such mailbox"), { permanent: true }));
      const failed = await queue({ template: "password-reset", data });
      await flushOutbox();
      expect((await EmailOutbox.findByPk(failed.id)).data).to.deep.equal({ name: "Ana" });

      send.mockRejectedValueOnce(new Error("timeout"));
      const retrying = await queue({ template: "password-reset", data });
      await flushOutbox();
      expect(await EmailOutbox.findByPk(retrying.id)).to.include({ status: "pending" });
      expect((await EmailOutbox.findByPk(retrying.id)).data).to.deep.equal(data);
    });

    it("claims in batches of 20 until nothing is due", async () => {
      await EmailOutbox.bulkCreate(
        Array.from({ length: 45 }, (_, i) => ({ toEmail: `user${i}@example.com`, template: "welcome", data: { name: "A" } })),
      );

      expect(await flushOutbox()).to.deep.equal({ sent: 45, failed: 0 });
      expect(send).toHaveBeenCalledTimes(45);
    });

    it("two flushers at once never send the same email (SKIP LOCKED)", async () => {
      await EmailOutbox.bulkCreate(
        Array.from({ length: 30 }, (_, i) => ({ toEmail: `user${i}@example.com`, template: "welcome", data: { name: "A" } })),
      );

      const [a, b] = await Promise.all([flushOutbox(), flushOutbox()]);

      expect(a.sent + b.sent).to.equal(30);
      const ids = send.mock.calls.map(([message]) => message.outboxId);
      expect(new Set(ids).size).to.equal(30);
    });

    it("enqueueEmail refuses an unknown template before writing anything", async () => {
      await expect(enqueueEmail({ to: "ana@example.com", template: "no-such-template" })).rejects.toThrow(
        "Unknown email template",
      );
      expect(await EmailOutbox.count()).to.equal(0);
    });

    describe("the poller (fake setInterval)", () => {
      const pollMs = env.email.outboxPollMs;

      beforeEach(() => {
        vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        env.email.outboxPollMs = 30_000;
      });

      afterEach(() => {
        stopOutboxPoller();
        env.email.outboxPollMs = pollMs;
      });

      it("flushes once at start, then every outboxPollMs, and once soon after each commit", async () => {
        await queue();
        startOutboxPoller();
        await until(() => send.mock.calls.length === 1, "the first flush");

        await queue();
        await vi.advanceTimersByTimeAsync(29_999);
        expect(send).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(1);
        await until(() => send.mock.calls.length === 2, "the interval flush");

        // Queued inside a transaction: sent after the commit, without waiting for the interval.
        await sequelize.transaction((transaction) =>
          enqueueEmail({ to: "ana@example.com", template: "welcome", data: { name: "Ana" } }, { transaction }),
        );
        await until(() => send.mock.calls.length === 3, "the after-commit flush");
      });

      it("logs a database outage once, not on every poll, and says when it's back", async () => {
        const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
        const info = vi.spyOn(logger, "info").mockImplementation(() => {});
        const query = vi.spyOn(sequelize, "query").mockRejectedValue(outage());

        startOutboxPoller();
        await until(() => query.mock.calls.length === 1, "the first poll");
        await vi.advanceTimersByTimeAsync(30_000);
        await until(() => query.mock.calls.length === 2, "the second poll");
        expect(warn).toHaveBeenCalledOnce();
        expect(warn.mock.calls[0][0]).to.include("database unavailable");

        query.mockRestore();
        await vi.advanceTimersByTimeAsync(30_000);
        await until(() => info.mock.calls.some(([line]) => line.includes("reachable again")), "the recovery line");
      });
    });
  });

  describe("reservations sweeper", () => {
    let product;
    let reservation;

    beforeEach(async () => {
      product = await createProduct({ onHand: 5 });
      reservation = await hold(await createUser(), [{ product, quantity: 2 }]);
      await expire(reservation.id);
    });

    it("sweep() releases expired holds and returns their stock", async () => {
      expect((await reload(product)).reserved).to.equal(2);

      await sweep();

      expect((await Reservation.findByPk(reservation.id)).status).to.equal("expired");
      expect((await reload(product)).reserved).to.equal(0);
    });

    it("runs every sweepMs once started, and only one timer however often it's started (fake setInterval)", async () => {
      vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
      const sweepMs = cartConfig.sweepMs;
      cartConfig.sweepMs = 60_000;
      const info = vi.spyOn(logger, "info").mockImplementation(() => {});
      try {
        startSweeper();
        startSweeper();
        expect(vi.getTimerCount()).to.equal(1);

        await vi.advanceTimersByTimeAsync(59_999);
        expect((await Reservation.findByPk(reservation.id)).status).to.equal("pending");

        await vi.advanceTimersByTimeAsync(1);
        await until(() => info.mock.calls.length > 0, "the sweep");
        expect(info.mock.calls[0][0]).to.equal("reservations sweep: released 1 expired hold(s)");
        expect((await Reservation.findByPk(reservation.id)).status).to.equal("expired");
      } finally {
        stopSweeper();
        cartConfig.sweepMs = sweepMs;
      }
      expect(vi.getTimerCount()).to.equal(0);
    });

    it("an outage is logged once and the recovery once; any other error is logged as an error", async () => {
      const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
      const info = vi.spyOn(logger, "info").mockImplementation(() => {});
      const error = vi.spyOn(logger, "error").mockImplementation(() => {});
      const transaction = vi.spyOn(sequelize, "transaction").mockRejectedValue(outage());

      await sweep();
      await sweep();
      expect(warn).toHaveBeenCalledOnce();

      transaction.mockRestore();
      await sweep();
      expect(info.mock.calls.map(([line]) => line)).to.include("reservations sweep: database reachable again");

      vi.spyOn(sequelize, "transaction").mockRejectedValueOnce(new Error("deadlock detected"));
      await sweep();
      expect(error).toHaveBeenCalledOnce();
      expect(error.mock.calls[0][0]).to.equal("reservations sweep failed");
    });
  });
});
