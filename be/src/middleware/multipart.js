// Multipart uploads (EXP-7, ITEMS_DFA 4.2). Only routes listed in require-json-body.js
// can reach these, and they go after requireAuth and requireRole, so nobody without access
// makes the server buffer a file.
const multer = require("multer");

const { AppError, validationFailed } = require("../shared/app-error");

const MB = 1024 * 1024;

// multer's limit codes, as sentences on the field the user can fix.
function limitError(error, { field, maxFiles, maxBytes, dataField }) {
  switch (error.code) {
    case "LIMIT_FILE_SIZE":
      return { field, message: `Each picture must be ${maxBytes / MB} MB or smaller` };
    case "LIMIT_FILE_COUNT":
      return { field, message: `Add up to ${maxFiles} pictures` };
    case "LIMIT_UNEXPECTED_FILE":
      // .array() reports one file too many this way too.
      return error.field === field
        ? { field, message: `Add up to ${maxFiles} pictures` }
        : { field, message: `Send pictures as "${field}" parts only` };
    case "LIMIT_FIELD_VALUE":
      return { field: dataField, message: `The "${dataField}" part is too large` };
    default:
      // LIMIT_PART_COUNT, LIMIT_FIELD_COUNT, LIMIT_FIELD_KEY, MISSING_FIELD_NAME.
      return { field: dataField, message: `Send one "${dataField}" part and up to ${maxFiles} pictures` };
  }
}

/**
 * Parses multipart/form-data into req.files (memory buffers, in part order) and req.body
 * (text parts). Limits stop the stream as soon as one is crossed. A request that isn't
 * multipart passes through untouched, and the route's next step refuses it.
 */
function acceptImages({ field, maxFiles, maxBytes, dataField = "data", maxDataBytes = 16 * 1024 }) {
  const upload = multer({
    storage: multer.memoryStorage(),
    // Browsers send file names as raw UTF-8. multer's latin1 default garbles anything non-ASCII.
    defParamCharset: "utf8",
    limits: {
      files: maxFiles,
      fileSize: maxBytes,
      fields: 1,
      fieldSize: maxDataBytes,
      parts: maxFiles + 1,
      headerPairs: 20,
    },
  }).array(field, maxFiles);

  return function acceptImagesMiddleware(req, res, next) {
    upload(req, res, (error) => {
      if (!error) return next();
      if (error instanceof multer.MulterError) {
        return next(validationFailed([limitError(error, { field, maxFiles, maxBytes, dataField })]));
      }
      // busboy couldn't parse the body: a broken boundary, or the upload was cut off.
      next(new AppError(400, "MALFORMED_BODY", "The upload couldn't be read. Try again."));
    });
  };
}

/**
 * Replaces req.body with the JSON in one text part, so the route's validators see real JSON
 * types and the same middleware/fields.js builders work for multipart and JSON routes.
 */
function jsonPart(name) {
  const fail = (message) => validationFailed([{ field: name, message }]);

  return function parseJsonPart(req, _res, next) {
    const raw = req.body?.[name];
    if (typeof raw !== "string") throw fail(`Send the details as a "${name}" part holding JSON`);
    let value;
    try {
      value = JSON.parse(raw);
    } catch {
      throw fail(`The "${name}" part isn't valid JSON`);
    }
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      throw fail(`The "${name}" part must be a JSON object`);
    }
    req.body = value;
    next();
  };
}

module.exports = { acceptImages, jsonPart };
