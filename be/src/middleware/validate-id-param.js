const { notFound } = require("../shared/app-error");

// bigint ids: digits only, 1 to 2^63 - 1. Anything else is 404 before a query runs,
// because Postgres would otherwise raise 22P02 or 22003 and the API would answer 500.
const MAX_BIGINT = 9223372036854775807n;
const DIGITS = /^[1-9][0-9]{0,18}$/;

function idParam(name) {
  return function validateIdParam(req, _res, next) {
    const value = req.params[name];
    if (!DIGITS.test(value) || BigInt(value) > MAX_BIGINT) {
      throw notFound();
    }
    next();
  };
}

module.exports = { idParam };
