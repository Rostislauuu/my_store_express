const { matchedData, validationResult } = require("express-validator");

const { validationFailed } = require("../shared/app-error");

// Runs express-validator chains, then either throws 400 VALIDATION_FAILED with
// fields: [{ field, message }] (EXP-3) or puts the validated, sanitized values on
// req.valid. Handlers read req.valid, never req.body or req.query, so unknown fields
// are dropped. (Express 5 re-parses req.query on every read, so sanitizers can't
// write back to it; matchedData is the reliable source.)
function validate(chains) {
  return async function validateRequest(req, _res, next) {
    for (const chain of chains) {
      await chain.run(req);
    }
    const result = validationResult(req);
    if (!result.isEmpty()) {
      const fields = result
        .array({ onlyFirstError: true })
        .map((error) => ({ field: error.path, message: error.msg }));
      throw validationFailed(fields);
    }
    req.valid = matchedData(req);
    next();
  };
}

module.exports = { validate };
