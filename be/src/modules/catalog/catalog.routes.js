// /api/v1/products: the public catalog (ITEMS_DFA section 7). No session needed.
const { Router } = require("express");

const { noStore } = require("../../middleware/no-store");
const { validate } = require("../../middleware/validate");
const { idParam } = require("../../middleware/validate-id-param");

const controller = require("./catalog.controller");
const rules = require("./catalog.validators");

const catalogRouter = Router();

/**
 * @openapi
 * /api/v1/products:
 *   get:
 *     tags: [Catalog]
 *     summary: List products, filtered and paginated
 *     description: |
 *       Public. On-sale products by default; `status=discontinued` or `all` to see the others.
 *       `available` is read from Postgres on every request, never from a cache. Not cached by
 *       the browser either (`no-store`): fe's query cache decides freshness.
 *     parameters:
 *       - $ref: "#/components/parameters/ProductStatusFilter"
 *       - $ref: "#/components/parameters/CreatedFrom"
 *       - $ref: "#/components/parameters/CreatedTo"
 *       - $ref: "#/components/parameters/ProductSortingParameter"
 *       - $ref: "#/components/parameters/SortingValue"
 *       - $ref: "#/components/parameters/Page"
 *       - $ref: "#/components/parameters/ProductPageSize"
 *     responses:
 *       200:
 *         description: One page of products.
 *         headers:
 *           X-Cache: { $ref: "#/components/headers/XCache" }
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/ProductPage" }
 *       400: { $ref: "#/components/responses/ValidationFailed" }
 */
catalogRouter.get("/", noStore, validate(rules.listRules), controller.listPublic);

/**
 * @openapi
 * /api/v1/products/{id}:
 *   get:
 *     tags: [Catalog]
 *     summary: One product, for its page
 *     description: |
 *       Public. Any status: a discontinued product still has a page that says so. The
 *       description and every picture in order (the first is the cover, also in `image`).
 *       Served through the Redis catalog cache, except `available`, which is read from
 *       Postgres on every request; for a live re-check, use `/availability`.
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer, minimum: 1 } }
 *     responses:
 *       200:
 *         description: The product.
 *         headers:
 *           X-Cache: { $ref: "#/components/headers/XCache" }
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [product]
 *               properties:
 *                 product: { $ref: "#/components/schemas/ProductDetail" }
 *       404: { $ref: "#/components/responses/NotFound" }
 */
catalogRouter.get("/:id", noStore, idParam("id"), controller.getPublic);

/**
 * @openapi
 * /api/v1/products/{id}/availability:
 *   get:
 *     tags: [Catalog]
 *     summary: What one product has left, and its price, right now
 *     description: Public. Read from Postgres on every request, never from a cache (CART_DFA), so a product page can refetch it freely.
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer, minimum: 1 } }
 *     responses:
 *       200:
 *         description: Live availability.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/ProductAvailability" }
 *       404: { $ref: "#/components/responses/NotFound" }
 */
catalogRouter.get("/:id/availability", noStore, idParam("id"), controller.getAvailability);

module.exports = { catalogRouter };
