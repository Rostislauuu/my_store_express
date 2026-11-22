// /api/v1/reservations: the checkout page and the order. Owned by the cart module,
// because checkout, purchase and cancellation are the cart's lifecycle. Someone else's
// reservation answers 404, the same as a missing or malformed id.
const { Router } = require("express");

const { noStore } = require("../../middleware/no-store");
const { requireAuth } = require("../../middleware/require-auth");
const { uuidParam } = require("../../middleware/validate-id-param");

const controller = require("./cart.controller");

const reservationsRouter = Router();

reservationsRouter.use(requireAuth, noStore);

/**
 * @openapi
 * /api/v1/reservations/{id}:
 *   get:
 *     tags: [Checkout]
 *     summary: A checkout hold or an order
 *     description: A pending hold past expiresAt is reported as expired, even before the sweep releases it.
 *     security: [{ accessCookie: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200:
 *         description: The reservation.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [reservation]
 *               properties:
 *                 reservation: { $ref: "#/components/schemas/Reservation" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       404: { $ref: "#/components/responses/NotFound" }
 */
reservationsRouter.get("/:id", uuidParam("id"), controller.getReservation);

/**
 * @openapi
 * /api/v1/reservations/{id}/confirm:
 *   post:
 *     tags: [Checkout]
 *     summary: Buy
 *     description: Confirms a live hold, and the confirmed reservation is the order. There's no payment provider and nothing is charged. The bought lines leave the cart. Repeating it returns the same order.
 *     security: [{ accessCookie: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       200:
 *         description: Bought. status is confirmed.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [reservation]
 *               properties:
 *                 reservation: { $ref: "#/components/schemas/Reservation" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       409: { $ref: "#/components/responses/ReservationConflict" }
 */
reservationsRouter.post("/:id/confirm", uuidParam("id"), controller.confirm);

/**
 * @openapi
 * /api/v1/reservations/{id}/release:
 *   post:
 *     tags: [Checkout]
 *     summary: Cancel checkout
 *     description: Returns the held stock and unfreezes the cart, lines unchanged. A hold that already ended is left as it is.
 *     security: [{ accessCookie: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: string, format: uuid } }
 *     responses:
 *       204: { description: Cancelled, or had already ended. }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       409: { $ref: "#/components/responses/ReservationConflict" }
 */
reservationsRouter.post("/:id/release", uuidParam("id"), controller.release);

module.exports = { reservationsRouter };
