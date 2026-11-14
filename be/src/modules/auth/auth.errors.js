const { AppError, conflict } = require("../../shared/app-error");

const invalidCredentials = () =>
  new AppError(401, "INVALID_CREDENTIALS", "Email or password is incorrect.");

const emailTaken = (field) => {
  const message = "An account with this email already exists.";
  return conflict("EMAIL_TAKEN", message, field ? { fields: [{ field, message }] } : {});
};

const tokenInvalid = () =>
  new AppError(400, "TOKEN_INVALID", "This link is invalid or has expired. Ask for a new one.");

const lastAdmin = () =>
  conflict("LAST_ADMIN", "The store needs at least one admin. Make someone else an admin first.");

module.exports = { invalidCredentials, emailTaken, tokenInvalid, lastAdmin };
