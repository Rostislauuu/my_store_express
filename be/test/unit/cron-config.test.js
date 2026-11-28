// [CRON-3] [CRON-7] The worker's configuration, and what its schedules do on DST days
// (CRON_DFA 1.6). The times are computed by the cron package itself, from a fixed start, so
// no clock is faked.
const { CronTime } = require("cron");

const { assertCronConfig, cronConfig } = require("../../src/config/cron");

const config = (overrides = {}) => ({
  ...cronConfig,
  timeZone: "Europe/Kyiv",
  schedules: { "pick-top-item": ["0 0 0 * * *", "CRON_PICK_TOP_ITEM"] },
  ...overrides,
});

/** The next `count` runs after `fromIso`, as [UTC instant, local wall time]. */
function nextRuns(expression, timeZone, fromIso, count) {
  const time = new CronTime(expression, timeZone);
  const runs = [];
  let from = new Date(fromIso);
  for (let i = 0; i < count; i += 1) {
    const next = time.getNextDateFrom(from, timeZone);
    runs.push([next.toUTC().toISO(), next.setZone(timeZone).toFormat("yyyy-MM-dd HH:mm")]);
    from = new Date(next.toMillis());
  }
  return runs;
}

describe("worker configuration [CRON-3]", () => {
  it("accepts the defaults: Europe/Kyiv, pick-top-item daily at midnight", () => {
    expect(cronConfig.timeZone).to.equal("Europe/Kyiv");
    expect(cronConfig.schedules["pick-top-item"][0]).to.equal("0 0 0 * * *");
    expect(() => assertCronConfig(config())).to.not.throw();
  });

  it("is off in tests unless CRON_ENABLED says otherwise", () => {
    expect(cronConfig.enabled).to.equal(false);
  });

  it("names the variable of an invalid expression, a five-field one, and an unknown zone, all at once", () => {
    const bad = config({
      timeZone: "Mars/Olympus",
      schedules: {
        a: ["0 0 25 * * *", "CRON_A"],
        b: ["0 0 * * *", "CRON_B"],
      },
    });

    expect(() => assertCronConfig(bad)).to.throw(/STORE_TIMEZONE="Mars\/Olympus"/);
    expect(() => assertCronConfig(bad)).to.throw(/CRON_A="0 0 25 \* \* \*" isn't a valid cron expression/);
    expect(() => assertCronConfig(bad)).to.throw(/CRON_B="0 0 \* \* \*" needs six fields, seconds first/);
  });
});

describe("schedules on DST days [CRON-7]", () => {
  // Kyiv: clocks jump 03:00 → 04:00 on 29 March 2026 and fall 04:00 → 03:00 on 25 October.
  it("pick-top-item at midnight Kyiv runs once a day across the spring change; UTC moves by an hour", () => {
    expect(nextRuns("0 0 0 * * *", "Europe/Kyiv", "2026-03-27T12:00:00Z", 3)).to.deep.equal([
      ["2026-03-27T22:00:00.000Z", "2026-03-28 00:00"],
      ["2026-03-28T22:00:00.000Z", "2026-03-29 00:00"],
      ["2026-03-29T21:00:00.000Z", "2026-03-30 00:00"],
    ]);
  });

  it("and across the autumn change", () => {
    expect(nextRuns("0 0 0 * * *", "Europe/Kyiv", "2026-10-23T12:00:00Z", 3)).to.deep.equal([
      ["2026-10-23T21:00:00.000Z", "2026-10-24 00:00"],
      ["2026-10-24T21:00:00.000Z", "2026-10-25 00:00"],
      ["2026-10-25T22:00:00.000Z", "2026-10-26 00:00"],
    ]);
  });

  it("05:30 Kyiv (auth-cleanup's planned slot) runs once at its local time on both change days", () => {
    expect(nextRuns("0 30 5 * * *", "Europe/Kyiv", "2026-03-28T12:00:00Z", 2)).to.deep.equal([
      ["2026-03-29T02:30:00.000Z", "2026-03-29 05:30"],
      ["2026-03-30T02:30:00.000Z", "2026-03-30 05:30"],
    ]);
    expect(nextRuns("0 30 5 * * *", "Europe/Kyiv", "2026-10-24T12:00:00Z", 2)).to.deep.equal([
      ["2026-10-25T03:30:00.000Z", "2026-10-25 05:30"],
      ["2026-10-26T03:30:00.000Z", "2026-10-26 05:30"],
    ]);
  });

  // Found while writing this test (cron 4.4.0): on the autumn day a time between 04:00 and
  // 04:59 is first worked out with the summer offset, so it fires an hour early as well.
  it("why daily jobs avoid 03:00 to 04:59 in Kyiv: 04:30 runs twice on the autumn day, at 03:30 and 04:30", () => {
    expect(nextRuns("0 30 4 * * *", "Europe/Kyiv", "2026-10-24T12:00:00Z", 3)).to.deep.equal([
      ["2026-10-25T01:30:00.000Z", "2026-10-25 03:30"],
      ["2026-10-25T02:30:00.000Z", "2026-10-25 04:30"],
      ["2026-10-26T02:30:00.000Z", "2026-10-26 04:30"],
    ]);
  });

  it("and 03:00 doesn't exist on the spring day, so it runs at 04:00, 23 hours after the day before", () => {
    expect(nextRuns("0 0 3 * * *", "Europe/Kyiv", "2026-03-28T12:00:00Z", 2)).to.deep.equal([
      ["2026-03-29T01:00:00.000Z", "2026-03-29 04:00"],
      ["2026-03-30T00:00:00.000Z", "2026-03-30 03:00"],
    ]);
  });

  it("and 03:30 exists twice on the autumn day, but runs once (the first, summer-time one)", () => {
    expect(nextRuns("0 30 3 * * *", "Europe/Kyiv", "2026-10-24T12:00:00Z", 2)).to.deep.equal([
      ["2026-10-25T00:30:00.000Z", "2026-10-25 03:30"],
      ["2026-10-26T01:30:00.000Z", "2026-10-26 03:30"],
    ]);
  });

  it("the same expression in another zone runs at that zone's midnight (New York, spring change on 8 March)", () => {
    expect(nextRuns("0 0 0 * * *", "America/New_York", "2026-03-07T12:00:00Z", 2)).to.deep.equal([
      ["2026-03-08T05:00:00.000Z", "2026-03-08 00:00"],
      ["2026-03-09T04:00:00.000Z", "2026-03-09 00:00"],
    ]);
  });
});
