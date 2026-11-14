// Built only from middleware/fields.js, so repeated query parameters
// (?page=1&page=2) are refused instead of reaching the database as arrays.
const { bodyEnum, queryEnum, queryInt, queryText } = require("../../middleware/fields");
const { ROLES } = require("../../shared/auth/roles");

const listUsersRules = [
  queryText("search", { label: "a search term", max: 100 }),
  queryEnum("role", ROLES),
  queryInt("page", { label: "Page", min: 1, max: 100_000, fallback: 1 }),
  queryInt("pageSize", { label: "Page size", min: 1, max: 100, fallback: 20 }),
];

const changeRoleRules = [bodyEnum("role", ROLES)];

module.exports = { listUsersRules, changeRoleRules };
