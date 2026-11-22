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
// The same, except a line break (multiline text such as a description).
const CONTROL_OR_FORMAT_BUT_NEWLINE = /(?!\n)[\p{Cc}\p{Cf}]/u;
const CONTROL = /\p{Cc}/u;
const MARKUP = /[<>]/;

const location = { body, query };

// The start every string field shares: optional or required, then a whole-value type check.
function stringField(where, field, { optional, requiredMessage }) {
  const chain = location[where](field);
  if (optional) chain.optional({ values: "falsy" });
  return chain.isString().withMessage(requiredMessage).bail();
}

/**
 * Free text, such as a name or a search. multiline: line breaks are allowed (\r\n becomes
 * \n); every other control or invisible character is still refused.
 */
function textField(where, field, { label, min = 1, max, optional = false, allowMarkup = false, multiline = false }) {
  return stringField(where, field, { optional, requiredMessage: `Enter ${label}` })
    .customSanitizer((value) => {
      const text = value.normalize("NFC");
      return multiline ? text.replace(/\r\n?/g, "\n") : text;
    })
    .trim()
    .isLength({ min })
    .withMessage(`Enter ${label}`)
    .bail()
    .isLength({ max })
    .withMessage(`Use ${max} characters or fewer`)
    .bail()
    .not()
    .matches(multiline ? CONTROL_OR_FORMAT_BUT_NEWLINE : CONTROL_OR_FORMAT)
    .withMessage(multiline ? "Remove hidden characters" : "Remove line breaks and hidden characters")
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

const SORTING_VALUES = ["ASC", "DESC"];

/**
 * Sorting, the same two query parameters on every list: sortingParameter names what to sort
 * by, from the list's own allowlist (so a client names a column but never sends SQL), and
 * sortingValue is ASC or DESC, in capitals. Both are optional; the controller fills in the
 * list's defaults. Spread into a rule list: [...querySorting(["createdAt", "price"])].
 */
const querySorting = (parameters) => [
  queryEnum("sortingParameter", parameters),
  queryEnum("sortingValue", SORTING_VALUES),
];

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

// An ISO 8601 instant that names its timezone: Z or ±hh:mm.
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

/**
 * An optional instant in the query string, turned into a Date. A timezone is required,
 * so the server never guesses whose midnight "2026-11-15" means (fe sends the instant
 * its own local midnight falls on).
 */
function queryDateTime(field, { label }) {
  const message = `${label} must be a date and time with a timezone, like 2026-11-15T00:00:00.000Z`;
  return query(field)
    .optional()
    .isString()
    .withMessage(message)
    .bail()
    .matches(ISO_INSTANT)
    .withMessage(message)
    .bail()
    // Calendar check: 2026-02-31 is refused, not rolled over to March.
    .isISO8601({ strict: true, strictSeparator: true })
    .withMessage(message)
    .bail()
    .customSanitizer((value) => new Date(value));
}

// Postgres integer: the largest value a quantity or price column can hold.
const INT4_MAX = 2_147_483_647;

/**
 * A whole number in a JSON body. Must be a JSON number, not a string: "2" is refused,
 * so the type check covers the whole value. Works with wildcard paths (items.*.quantity).
 */
function bodyInt(field, { min, max = INT4_MAX, label, optional = false, message: customMessage }) {
  const message =
    customMessage ??
    (max >= INT4_MAX ? `${label} must be a whole number of ${min} or more` : `${label} must be a whole number from ${min} to ${max}`);
  const chain = body(field);
  if (optional) chain.optional({ values: "undefined" });
  return chain.custom((value) => Number.isInteger(value) && value >= min && value <= max).withMessage(message);
}

/**
 * A JSON array of objects, from min to max long. uniqueBy: a key no two elements may share.
 * Each element's own fields get their own rules (items.*.productId).
 */
function bodyArray(field, { min, max, label, uniqueBy }) {
  return body(field)
    .custom((value) => Array.isArray(value) && value.length >= min && value.length <= max)
    .withMessage(`Send ${label} as a list of ${min} to ${max}`)
    .bail()
    .custom((value) => value.every((item) => item !== null && typeof item === "object" && !Array.isArray(item)))
    .withMessage(`Each of ${label} must be an object`)
    .bail()
    .custom((value) => !uniqueBy || new Set(value.map((item) => item[uniqueBy])).size === value.length)
    .withMessage(`Each ${uniqueBy} can appear only once in ${label}`);
}

/** Requires at least one of several optional body fields. The error lands on the first. */
function bodyAnyOf(fields, { message }) {
  return body(fields[0])
    .custom((_value, { req }) => fields.some((field) => req.body?.[field] !== undefined))
    .withMessage(message);
}

module.exports = {
  bodyText,
  queryText,
  bodyEmail,
  bodyPassword,
  bodyToken,
  bodyEnum,
  queryEnum,
  querySorting,
  SORTING_VALUES,
  queryInt,
  queryDateTime,
  bodyInt,
  bodyArray,
  bodyAnyOf,
};
