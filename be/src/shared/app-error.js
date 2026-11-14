// Every error the API answers with on purpose. The error handler turns it into
// { error: { code, message, ...extra } }.
class AppError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

// fields: [{ field, message }], the shape fe maps onto form fields.
const validationFailed = (fields, message = "Some fields are invalid.") =>
  new AppError(400, "VALIDATION_FAILED", message, { fields });

const fieldError = (status, code, field, message) =>
  new AppError(status, code, message, { fields: [{ field, message }] });

const unauthenticated = (message = "Sign in to continue.") =>
  new AppError(401, "UNAUTHENTICATED", message);

const forbidden = (message = "You don't have access to this.") =>
  new AppError(403, "FORBIDDEN", message);

const notFound = (message = "Not found.") => new AppError(404, "NOT_FOUND", message);

const conflict = (code, message, extra) => new AppError(409, code, message, extra);

module.exports = {
  AppError,
  validationFailed,
  fieldError,
  unauthenticated,
  forbidden,
  notFound,
  conflict,
};
