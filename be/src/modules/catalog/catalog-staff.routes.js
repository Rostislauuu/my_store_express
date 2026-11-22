// /api/v1/staff/products (ITEMS_DFA). Every route is staff or admin only. The guards sit on
// the router, so a new route can't be left open by mistake, and they run before any body is
// read: nobody without access makes the server buffer an upload.
// Order inside the create route: limiter, multipart parsing, the JSON "data" part, validate.
const { Router } = require("express");

const { catalogConfig } = require("../../config/catalog");
const { acceptImages, jsonPart } = require("../../middleware/multipart");
const { noStore } = require("../../middleware/no-store");
const { catalogWriteLimiter } = require("../../middleware/rate-limit");
const { requireAuth } = require("../../middleware/require-auth");
const { requireRole } = require("../../middleware/require-role");
const { validate } = require("../../middleware/validate");

const controller = require("./catalog.controller");
const rules = require("./catalog.validators");

const staffProductsRouter = Router();

staffProductsRouter.use(requireAuth, requireRole("staff"), noStore);

/**
 * @openapi
 * /api/v1/staff/products:
 *   get:
 *     tags: ["Staff: products"]
 *     summary: List products with their stock, filtered and paginated
 *     description: Every status by default. Carries on_hand and reserved, which the public list doesn't.
 *     security: [{ accessCookie: [] }]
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
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/StaffProductPage" }
 *       400: { $ref: "#/components/responses/ValidationFailed" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 */
staffProductsRouter.get("/", validate(rules.listRules), controller.listStaff);

/**
 * @openapi
 * /api/v1/staff/products:
 *   post:
 *     tags: ["Staff: products"]
 *     summary: Create an item with up to 5 pictures
 *     description: |
 *       `multipart/form-data`, the one route that isn't JSON-only: one `data` part holding JSON,
 *       and 0 to 5 `images` parts. Picture order is part order; the first is the cover.
 *       Each picture must be a JPEG, PNG or WebP of at most 5 MB. It's decoded, turned upright,
 *       stripped of metadata and re-encoded to WebP (1600 px and a 400 px thumbnail); the
 *       uploaded bytes are never served. The item is created `active`, with its pictures, all
 *       or nothing, and recorded in the audit log.
 *     security: [{ accessCookie: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             required: [data]
 *             properties:
 *               data: { $ref: "#/components/schemas/CreateProductData" }
 *               images:
 *                 type: array
 *                 maxItems: 5
 *                 items: { type: string, format: binary }
 *           encoding:
 *             data: { contentType: application/json }
 *             images: { contentType: "image/jpeg, image/png, image/webp" }
 *     responses:
 *       201:
 *         description: Created.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [product]
 *               properties:
 *                 product: { $ref: "#/components/schemas/CreatedProduct" }
 *       400: { $ref: "#/components/responses/ProductRejected" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       409: { $ref: "#/components/responses/NameTaken" }
 *       415: { $ref: "#/components/responses/UnsupportedMediaType" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
staffProductsRouter.post(
  "/",
  catalogWriteLimiter,
  acceptImages({ field: "images", maxFiles: catalogConfig.maxImages, maxBytes: catalogConfig.maxImageBytes }),
  jsonPart("data"),
  validate(rules.createRules),
  controller.create,
);

module.exports = { staffProductsRouter };
