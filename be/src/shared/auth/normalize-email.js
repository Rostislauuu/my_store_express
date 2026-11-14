// The one normalization: trim and lowercase. No Gmail dot or plus removal,
// because that changes the address on other providers.
const normalizeEmail = (value) => (typeof value === "string" ? value.trim().toLowerCase() : value);

module.exports = { normalizeEmail };
