// Public API of the docs module.
const { createDocsRouter } = require("./docs.routes");
const { buildOpenApiSpec } = require("./docs.spec");

module.exports = { createDocsRouter, buildOpenApiSpec };
