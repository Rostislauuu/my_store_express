// /api/v1/cart (CART_DFA section 7). Every route is the caller's own cart: there are
// no cart or line ids, so there's no ownership check to forget.
// Order inside a route: requireAuth (router level), id param, limiter, validate, handler.
const { Router } = require("express");

const { noStore } = require("../../middleware/no-store");
const { checkoutLimiter } = require("../../middleware/rate-limit");
const { requireAuth } = require("../../middleware/require-auth");
const { requireVerifiedEmail } = require("../../middleware/require-verified-email");
const { validate } = require("../../middleware/validate");
const { idParam } = require("../../middleware/validate-id-param");

const controller = require("./cart.controller");
const rules = require("./cart.validators");

const cartRouter = Router();

cartRouter.use(requireAuth, noStore);

/**
 * @openapi
 * /api/v1/cart:
 *   get:
 *     tags: [Cart]
 *     summary: The caller's cart, with every line recomputed
 *     description: Each line's state, price notice and availability are derived on this read, never stored. A customer without a cart gets an empty one, and nothing is created.
 *     security: [{ accessCookie: [] }]
 *     responses:
 *       200:
 *         description: The cart.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [cart]
 *               properties:
 *                 cart: { $ref: "#/components/schemas/Cart" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 */
cartRouter.get("/", controller.getCart);

/**
 * @openapi
 * /api/v1/cart/items:
 *   post:
 *     tags: [Cart]
 *     summary: Add a product, or add to its line
 *     description: Holds no stock. Refused above what the customer can buy right now. The current price becomes the line's last seen price.
 *     security: [{ accessCookie: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [productId, quantity]
 *             properties:
 *               productId: { type: integer, minimum: 1 }
 *               quantity: { type: integer, minimum: 1, maximum: 99, description: "Added to the line's quantity. The total can't pass 99." }
 *     responses:
 *       204: { description: Added. }
 *       400: { $ref: "#/components/responses/ValidationFailed" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       409: { $ref: "#/components/responses/CartItemConflict" }
 */
cartRouter.post("/items", validate(rules.addItemRules), controller.addItem);

/**
 * @openapi
 * /api/v1/cart/items/{productId}:
 *   patch:
 *     tags: [Cart]
 *     summary: Change a line's quantity, acknowledge its price, or both
 *     description: An increase is checked like an add. A decrease is always allowed. seenPriceCents ("Got it") must equal the current price.
 *     security: [{ accessCookie: [] }]
 *     parameters:
 *       - { in: path, name: productId, required: true, schema: { type: integer, minimum: 1 } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             minProperties: 1
 *             properties:
 *               quantity: { type: integer, minimum: 1, maximum: 99 }
 *               seenPriceCents: { type: integer, minimum: 0 }
 *     responses:
 *       204: { description: Updated. }
 *       400: { $ref: "#/components/responses/ValidationFailed" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       409: { $ref: "#/components/responses/CartItemConflict" }
 *   delete:
 *     tags: [Cart]
 *     summary: Remove a line
 *     security: [{ accessCookie: [] }]
 *     parameters:
 *       - { in: path, name: productId, required: true, schema: { type: integer, minimum: 1 } }
 *     responses:
 *       204: { description: Removed, or wasn't in the cart. }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       409: { $ref: "#/components/responses/CartItemConflict" }
 */
cartRouter.patch("/items/:productId", idParam("productId"), validate(rules.updateItemRules), controller.updateItem);
cartRouter.delete("/items/:productId", idParam("productId"), controller.removeItem);

/**
 * @openapi
 * /api/v1/cart/checkout:
 *   post:
 *     tags: [Checkout]
 *     summary: Hold the whole cart for 15 minutes
 *     description: |
 *       Send exactly the lines on screen, each with the price that was rendered. All or nothing: if any line can't be held, nothing is held and every blocked line is listed with its reason. A price changed even a second before the click comes back as PRICE_CHANGED with the current price.
 *
 *       Needs a verified email when REQUIRE_VERIFIED_EMAIL is on. 20 checkouts per user per 15 minutes.
 *     security: [{ accessCookie: [] }]
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [items]
 *             properties:
 *               items:
 *                 type: array
 *                 minItems: 1
 *                 maxItems: 50
 *                 description: No productId twice.
 *                 items:
 *                   type: object
 *                   required: [productId, quantity, expectedPriceCents]
 *                   properties:
 *                     productId: { type: integer, minimum: 1 }
 *                     quantity: { type: integer, minimum: 1, maximum: 99 }
 *                     expectedPriceCents: { type: integer, minimum: 0, description: The price the line showed. }
 *     responses:
 *       201:
 *         description: Held. Go to the checkout page.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [reservation]
 *               properties:
 *                 reservation: { $ref: "#/components/schemas/Reservation" }
 *       400: { $ref: "#/components/responses/ValidationFailed" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       403: { $ref: "#/components/responses/EmailNotVerified" }
 *       409: { $ref: "#/components/responses/CheckoutConflict" }
 *       429: { $ref: "#/components/responses/RateLimited" }
 */
cartRouter.post(
  "/checkout",
  requireVerifiedEmail,
  checkoutLimiter,
  validate(rules.checkoutRules),
  controller.checkout,
);

module.exports = { cartRouter };
