// Built only from middleware/fields.js, so repeated query parameters are refused and
// text is normalized and checked the same way as everywhere else.
const { catalogConfig } = require("../../config/catalog");
const { bodyInt, bodyText, queryDateTime, queryEnum, queryInt, querySorting } = require("../../middleware/fields");
const { formatCents } = require("../../shared/money");

// Both lists (public and staff). The default status differs, so the controller sets it.
const listRules = [
  queryEnum("status", catalogConfig.statusFilters),
  queryDateTime("createdFrom", { label: "createdFrom" }),
  queryDateTime("createdTo", { label: "createdTo" })
    .bail()
    // createdFrom's own rule reports a bad value; this only compares two good ones.
    .custom((createdTo, { req }) => {
      const createdFrom = Date.parse(req.query.createdFrom);
      return Number.isNaN(createdFrom) || createdFrom < createdTo.getTime();
    })
    .withMessage("createdTo must be after createdFrom"),
  ...querySorting(catalogConfig.sortingParameters),
  queryInt("page", { label: "Page", min: 1, max: 100_000, fallback: 1 }),
  queryInt("pageSize", { label: "Page size", min: 1, max: catalogConfig.pageSize.max, fallback: catalogConfig.pageSize.fallback }),
];

// The "data" part of POST /staff/products, parsed from JSON by jsonPart. Fields not listed
// here (a "status", say) never reach the service: a new item is always active.
const createRules = [
  bodyText("name", { label: "a name", max: catalogConfig.maxNameLength }),
  bodyText("description", {
    label: "a description",
    min: 0,
    max: catalogConfig.maxDescriptionLength,
    optional: true,
    multiline: true,
  }),
  bodyInt("priceCents", {
    min: catalogConfig.minPriceCents,
    max: catalogConfig.maxPriceCents,
    message: `Enter a price from ${formatCents(catalogConfig.minPriceCents)} to ${formatCents(catalogConfig.maxPriceCents)}`,
  }),
  bodyInt("onHand", {
    min: 0,
    max: catalogConfig.maxOnHand,
    message: `Enter a stock count from 0 to ${catalogConfig.maxOnHand.toLocaleString("en-US")}`,
  }),
];

module.exports = { listRules, createRules };
