// GET /api/docs (Swagger UI) and GET /api/openapi.json (the raw document).
// Mounted only when API_DOCS is on (default: everywhere except production).
const { Router } = require("express");
const swaggerUi = require("swagger-ui-express");

const { buildOpenApiSpec } = require("./docs.spec");

function createDocsRouter() {
  const spec = buildOpenApiSpec();
  const docsRouter = Router();

  docsRouter.get("/api/openapi.json", (_req, res) => {
    res.json(spec);
  });

  docsRouter.use(
    "/api/docs",
    swaggerUi.serve,
    swaggerUi.setup(spec, {
      customSiteTitle: "my_store API",
      swaggerOptions: {
        // Endpoints open with their example request ready to send.
        tryItOutEnabled: true,
        displayRequestDuration: true,
      },
    }),
  );

  return docsRouter;
}

module.exports = { createDocsRouter };
