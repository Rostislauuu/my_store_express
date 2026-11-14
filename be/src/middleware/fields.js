// Rule builders for every field the API accepts. Validators never call body() or
// query() directly; they compose these, so each field gets the same baseline:
//
// 1. Type first, on the whole value. express-validator runs standard validators and
//    sanitizers on each element of an array, so ?page=1&page=2 or {"name": ["a"]}
//    would otherwise slip through. isString() checks the value as a whole.
// 2. Unicode NFC normalization, so the same text is always stored as the same bytes.
// 3. No control or invisible format characters (newlines, NUL, zero-width spaces,
//    right-to-left overrides), which break layouts and disguise text.
// 4. Plain-text fields refuse < and >. Output is still escaped wherever text is shown
//    (React, email templates); this is the second layer, not the only one.
// 5. Length limits on everything.
//
// Rejected, never silently stripped: the user sees what was wrong.
// Handlers read req.valid (see validate.js), so fields without a rule never arrive.
const { body, query } = require("express-validator");

const { env } = require("../config/env");
const { normalizeEmail } = require("../shared/auth/normalize-email");
const { checkEmailDomain } = require("../shared/email/email-domain");

// Cc: control characters (\n, \t, NUL). Cf: invisible format characters
// (zero-width space and joiner, soft hyphen, bidi overrides such as U+202E).
const CONTROL_OR_FORMAT = /[\p{Cc}\p{Cf}]/u;
const CONTROL = /\p{Cc}/u;
const MARKUP = /[<>]/;

const location = { body, query };

// The start every string field shares: optional or required, then a whole-value type check.
function stringField(where, field, { optional, requiredMessage }) {
  const chain = location[where](field);
  if (optional) chain.optional({ values: "falsy" });
  return chain.isString().withMessage(requiredMessage).bail();
}

/** Free text, such as a name or a search. */
function textField(where, field, { label, min = 1, max, optional = false, allowMarkup = false }) {
  return stringField(where, field, { optional, requiredMessage: `Enter ${label}` })
    .customSanitizer((value) => value.normalize("NFC"))
    .trim()
    .isLength({ min })
    .withMessage(`Enter ${label}`)
    .bail()
    .isLength({ max })
    .withMessage(`Use ${max} characters or fewer`)
    .bail()
    .not()
    .matches(CONTROL_OR_FORMAT)
    .withMessage("Remove line breaks and hidden characters")
    .bail()
    .custom((value) => allowMarkup || !MARKUP.test(value))
    .withMessage("Remove the < and > characters");
}

const bodyText = (field, options) => textField("body", field, options);
const queryText = (field, options) => textField("query", field, { optional: true, ...options });

/**
 * An email address. Trimmed here, lowercased by the User model. No validator.js
 * normalizeEmail(): it removes Gmail dots, which changes the address on other providers.
 * deliverable: also check that the domain accepts mail (for addresses we'll write to).
 */
function bodyEmail(field, { deliverable = false } = {}) {
  const chain = stringField("body", field, { requiredMessage: "Enter your email" })
    .trim()
    .notEmpty()
    .withMessage("Enter your email")
    .bail()
    .isLength({ max: 254 })
    .withMessage("Email must be 254 characters or fewer")
    .bail()
    // isEmail already refuses spaces, control characters, < and >.
    .isEmail()
    .withMessage("Enter a valid email address");
  if (!deliverable) return chain;
  return chain.bail().custom(async (value) => {
    if (!env.auth.emailDomainCheck) return;
    const { deliverable: ok } = await checkEmailDomain(value);
    if (!ok) throw new Error("This email domain can't receive email. Check it for typos.");
  });
}

/**
 * A password. Never trimmed: spaces are characters. NFKC-normalized (NIST SP 800-63B),
 * so the same password typed on two keyboards matches; every password field uses this
 * builder, so register, login and re-authentication normalize the same way.
 * kind "new" applies the length rules and, optionally, "not your email" and
 * "not your current password". kind "current" only requires a value.
 */
function bodyPassword(field, { kind, message = "Enter your password", emailOf, differentFrom } = {}) {
  const chain = stringField("body", field, { requiredMessage: message })
    .customSanitizer((value) => value.normalize("NFKC"))
    .notEmpty()
    .withMessage(message)
    .bail()
    .not()
    .matches(CONTROL)
    .withMessage("Passwords can't contain line breaks or control characters")
    .bail();
  if (kind !== "new") return chain.isLength({ max: 1024 }).withMessage("That password is too long");

  return chain
    .isLength({ min: 8 })
    .withMessage("Use at least 8 characters")
    .bail()
    .isLength({ max: 128 })
    .withMessage("Use 128 characters or fewer")
    .bail()
    .custom((value, { req }) => {
      const userEmail = emailOf?.(req);
      if (typeof userEmail === "string" && value.trim().toLowerCase() === normalizeEmail(userEmail)) {
        throw new Error("Don't use your email as your password.");
      }
      if (differentFrom && value === req.body?.[differentFrom]?.normalize?.("NFKC")) {
        throw new Error("Choose a password that's different from your current one.");
      }
      return true;
    });
}

/** A one-time token from an email link. Its exact format is checked by the service. */
const bodyToken = (field = "token") =>
  stringField("body", field, { requiredMessage: "This link is invalid." })
    .isLength({ max: 64 })
    .withMessage("This link is invalid.");

/** One of a fixed list of values. */
function enumField(where, field, values, { optional = false } = {}) {
  const message = `Choose one of: ${values.join(", ")}`;
  return stringField(where, field, { optional, requiredMessage: message }).isIn(values).withMessage(message);
}

const bodyEnum = (field, values) => enumField("body", field, values);
const queryEnum = (field, values) => enumField("query", field, values, { optional: true });

/** A whole number in the query string, with a default when it's missing. */
function queryInt(field, { min, max, fallback, label }) {
  const message = `${label} must be a whole number from ${min} to ${max}`;
  return query(field)
    .default(String(fallback))
    .isString()
    .withMessage(message)
    .bail()
    .isInt({ min, max })
    .withMessage(message)
    .bail()
    .toInt();
}

module.exports = {
  bodyText,
  queryText,
  bodyEmail,
  bodyPassword,
  bodyToken,
  bodyEnum,
  queryEnum,
  queryInt,
};
