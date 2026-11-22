// Builds the OpenAPI document (SET-10) from the @openapi JSDoc block above each route
// in modules/*/*.routes.js, plus the shared pieces in docs.components.js.
// The same document is served at /api/docs and exported to be/openapi.json, which is
// the contract fe generates its types from, so a route without a block is a docs bug.
const path = require("node:path");

const swaggerJsdoc = require("swagger-jsdoc");

const { version } = require("../../../package.json");

const { components } = require("./docs.components");

const MODULES_DIR = path.join(__dirname, "..");

const definition = {
  openapi: "3.0.3",
  info: {
    title: "my_store API",
    version,
    description: [
      "JSON in and out. Every error is `{ \"error\": { \"code\", \"message\", ... } }`; validation errors add `fields: [{ field, message }]`.",
      "",
      "**Sessions** are `httpOnly` cookies, so Swagger UI can't set them by hand: call `POST /api/v1/auth/login` (or register) with **Try it out**, and the browser sends the cookies on later calls.",
      "",
      "**CSRF:** state-changing requests must come from an origin in `CORS_ORIGINS`. To use **Try it out** for them here, add this page's origin (for example `http://localhost:8000`) to `CORS_ORIGINS`.",
      "",
      "Every state-changing request can also return `403 ORIGIN_NOT_ALLOWED`, `415 UNSUPPORTED_MEDIA_TYPE` and, on rate-limited routes, `429 RATE_LIMITED`.",
    ].join("\n"),
  },
  // Relative, so Try it out calls the server that serves this page.
  servers: [{ url: "/" }],
  tags: [
    { name: "Health", description: "Liveness and database status" },
    { name: "Auth", description: "Accounts and sessions (AUTH_DFA stage A)" },
    { name: "Auth: email flows", description: "Verification, reset and email change (AUTH_DFA stage B)" },
    { name: "Admin: users", description: "Role management. Admin only" },
    { name: "Catalog", description: "Products anyone can browse (ITEMS_DFA)" },
    { name: "Staff: products", description: "Items and their pictures. Staff and admin only (ITEMS_DFA)" },
    { name: "Cart", description: "The caller's cart. Holds no stock (CART_DFA)" },
    { name: "Checkout", description: "15-minute holds and buying them. No payment provider (CART_DFA)" },
  ],
  components,
};

function buildOpenApiSpec() {
  return swaggerJsdoc({
    definition,
    apis: [path.join(MODULES_DIR, "*", "*.routes.js")],
    failOnErrors: true,
  });
}

module.exports = { buildOpenApiSpec };
