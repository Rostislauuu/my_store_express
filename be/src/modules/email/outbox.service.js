const { ConnectionError, QueryTypes } = require("sequelize");

const { env } = require("../../config/env");
const { EmailOutbox, sequelize } = require("../../models");
const { reservedEmailDomain } = require("../../shared/email/email-domain");
const { logger } = require("../../shared/logger");

const { getTemplate } = require("./email.templates");
const { createTransport } = require("./transports");

const BATCH_SIZE = 20;
const MAX_ATTEMPTS = 5;
// A claimed row comes back if its sender dies without reporting.
const LEASE_SECONDS = 5 * 60;
// 1, 2, 4, 8 minutes between attempts.
const backoffMs = (attempts) => 2 ** (attempts - 1) * 60 * 1000;

let transport;
const getTransport = () => {
  transport ??= createTransport(env.email.transport);
  return transport;
};

/**
 * Queues an email in the caller's transaction, so it exists only if the change it
 * reports is committed. Rendering the template up front catches a bad name early.
 */
async function enqueueEmail({ to, template, data = {}, userId = null }, { transaction } = {}) {
  getTemplate(template).render(data);
  const row = await EmailOutbox.create({ toEmail: to, template, data, userId }, { transaction });
  // Send soon after commit instead of waiting for the next poll.
  if (transaction) transaction.afterCommit(scheduleFlush);
  else scheduleFlush();
  return row;
}

// Claims due rows with SKIP LOCKED, so two flushers (API process and, from M7,
// the worker) never take the same row. The claim commits before sending: no
// transaction stays open during a network call.
function claimDueRows() {
  return sequelize.query(
    `
    UPDATE email_outbox
    SET    status = 'sending',
           attempts = attempts + 1,
           next_attempt_at = now() + make_interval(secs => :lease),
           updated_at = now()
    WHERE  id IN (
      SELECT id FROM email_outbox
      WHERE  status IN ('pending', 'sending') AND next_attempt_at <= now()
      ORDER  BY next_attempt_at
      LIMIT  :limit
      FOR UPDATE SKIP LOCKED
    )
    RETURNING id, user_id AS "userId", to_email AS "toEmail", template, data, attempts
    `,
    { replacements: { lease: LEASE_SECONDS, limit: BATCH_SIZE }, type: QueryTypes.SELECT },
  );
}

// The data without the template's one-time links, for a row that's done (sent or failed).
function withoutSecrets(template, data) {
  const kept = { ...data };
  for (const field of template.secretFields) delete kept[field];
  return kept;
}

async function sendRow(row) {
  const template = getTemplate(row.template);
  const rendered = template.render(row.data);
  const activeTransport = getTransport();
  try {
    const reserved = activeTransport.deliversToInboxes ? reservedEmailDomain(row.toEmail) : null;
    if (reserved) {
      throw Object.assign(new Error(`Not sent: ${reserved} is a reserved domain that can't receive email (a seed or test address)`), {
        permanent: true,
      });
    }
    const { messageId } = await activeTransport.send({
      to: row.toEmail,
      from: env.email.from,
      ...rendered,
      template: row.template,
      data: row.data,
      outboxId: String(row.id),
    });
    await EmailOutbox.update(
      {
        status: "sent",
        sentAt: new Date(),
        provider: activeTransport.name,
        providerMessageId: messageId,
        lastError: null,
        data: withoutSecrets(template, row.data),
      },
      { where: { id: row.id } },
    );
    return true;
  } catch (error) {
    const giveUp = error.permanent === true || row.attempts >= MAX_ATTEMPTS;
    await EmailOutbox.update(
      {
        status: giveUp ? "failed" : "pending",
        nextAttemptAt: new Date(Date.now() + backoffMs(row.attempts)),
        lastError: String(error.message ?? error).slice(0, 2000),
        provider: activeTransport.name,
        // A row that will never be sent has no reason to keep a live one-time link.
        ...(giveUp ? { data: withoutSecrets(template, row.data) } : {}),
      },
      { where: { id: row.id } },
    );
    logger.warn(`email ${row.id} (${row.template}) ${giveUp ? "failed" : "will retry"}: ${error.message}`);
    return false;
  }
}

/**
 * Sends every due email. Delivery is at least once: a crash between sending and
 * marking the row sent sends it again after the lease. The M7 worker's
 * flush-email-outbox job calls this same function.
 */
async function flushOutbox() {
  const result = { sent: 0, failed: 0 };
  for (;;) {
    const rows = await claimDueRows();
    for (const row of rows) {
      if (await sendRow(row)) result.sent += 1;
      else result.failed += 1;
    }
    if (rows.length < BATCH_SIZE) return result;
  }
}

// In-process scheduling: a poll as a backstop, plus a flush right after each commit.
// The running flag stops one process from overlapping itself; SKIP LOCKED handles
// other processes.
let running = false;
let rerun = false;
let timer = null;

// While Postgres is down every poll fails the same way, so that's logged once
// rather than every few seconds.
let databaseDown = false;

async function runFlush() {
  if (running) {
    rerun = true;
    return;
  }
  running = true;
  try {
    do {
      rerun = false;
      await flushOutbox();
    } while (rerun);
    if (databaseDown) logger.info("email outbox: database reachable again");
    databaseDown = false;
  } catch (error) {
    if (error instanceof ConnectionError) {
      const reason = error.message || error.parent?.code || error.name;
      if (!databaseDown) logger.warn(`email outbox paused: database unavailable (${reason})`);
      databaseDown = true;
    } else {
      logger.error("email outbox flush failed", error);
    }
  } finally {
    running = false;
  }
}

function scheduleFlush() {
  if (env.email.outboxPollMs > 0) setImmediate(runFlush);
}

function startOutboxPoller() {
  if (env.email.outboxPollMs <= 0 || timer) return;
  timer = setInterval(runFlush, env.email.outboxPollMs);
  timer.unref();
  scheduleFlush();
}

function stopOutboxPoller() {
  clearInterval(timer);
  timer = null;
}

module.exports = { enqueueEmail, flushOutbox, startOutboxPoller, stopOutboxPoller };
