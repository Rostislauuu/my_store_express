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

// uuid ids (reservations): a malformed one is 404 before a query, for the same reason
// (Postgres would raise 22P02). Also means ids can't be probed by shape.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function uuidParam(name) {
  return function validateUuidParam(req, _res, next) {
    if (!UUID.test(req.params[name])) throw notFound();
    next();
  };
}

module.exports = { idParam, uuidParam };
