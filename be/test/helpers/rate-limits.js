// The limiters keep their counts in memory for the life of the process, and Supertest
// calls always come from 127.0.0.1. Files that make many calls to one IP-keyed limiter
// reset it before each test, so a test never fails because of the ones before it.
const limiters = require("../../src/middleware/rate-limit");

const LOOPBACK = "127.0.0.1";

/** Clears every IP-keyed count for the test client. Per-user and per-email keys are new in every test anyway. */
function resetIpRateLimits() {
  for (const limiter of Object.values(limiters)) limiter.resetKey(LOOPBACK);
}

module.exports = { resetIpRateLimits };
