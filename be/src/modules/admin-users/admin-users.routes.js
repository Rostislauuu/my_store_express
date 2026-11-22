// /api/v1/admin/users. Every route is admin-only.
const { Router } = require("express");

const { noStore } = require("../../middleware/no-store");
const { requireAuth } = require("../../middleware/require-auth");
const { requireRole } = require("../../middleware/require-role");
const { validate } = require("../../middleware/validate");
const { idParam } = require("../../middleware/validate-id-param");

const controller = require("./admin-users.controller");
const rules = require("./admin-users.validators");

const adminUsersRouter = Router();

adminUsersRouter.use(requireAuth, requireRole("admin"), noStore);

/**
 * @openapi
 * /api/v1/admin/users:
 *   get:
 *     tags: ["Admin: users"]
 *     summary: List users, filtered and paginated
 *     description: Newest first. Deleted accounts are never listed.
 *     security: [{ accessCookie: [] }]
 *     parameters:
 *       - { in: query, name: search, schema: { type: string, maxLength: 100 }, description: Part of an email or name. }
 *       - { in: query, name: role, schema: { $ref: "#/components/schemas/Role" } }
 *       - { in: query, name: page, schema: { type: integer, minimum: 1, maximum: 100000, default: 1 } }
 *       - { in: query, name: pageSize, schema: { type: integer, minimum: 1, maximum: 100, default: 20 } }
 *     responses:
 *       200:
 *         description: One page of users.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [items, page, pageSize, total]
 *               properties:
 *                 items: { type: array, items: { $ref: "#/components/schemas/AdminUser" } }
 *                 page: { type: integer }
 *                 pageSize: { type: integer }
 *                 total: { type: integer }
 *       400: { $ref: "#/components/responses/ValidationFailed" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 */
adminUsersRouter.get("/", validate(rules.listUsersRules), controller.list);

/**
 * @openapi
 * /api/v1/admin/users/{id}/role:
 *   patch:
 *     tags: ["Admin: users"]
 *     summary: Change a user's role
 *     description: The new role applies from the user's next request (the role is read from the database on every request). Recorded in the audit log.
 *     security: [{ accessCookie: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer, minimum: 1 } }
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [role]
 *             properties:
 *               role: { $ref: "#/components/schemas/Role" }
 *     responses:
 *       200:
 *         description: Role changed.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               required: [user]
 *               properties:
 *                 user: { $ref: "#/components/schemas/AdminUser" }
 *       400: { $ref: "#/components/responses/ValidationFailed" }
 *       401: { $ref: "#/components/responses/Unauthenticated" }
 *       403: { $ref: "#/components/responses/Forbidden" }
 *       404: { $ref: "#/components/responses/NotFound" }
 *       409:
 *         description: CANNOT_CHANGE_OWN_ROLE or LAST_ADMIN.
 *         content:
 *           application/json:
 *             schema: { $ref: "#/components/schemas/Error" }
 */
adminUsersRouter.patch("/:id/role", idParam("id"), validate(rules.changeRoleRules), controller.changeRole);

module.exports = { adminUsersRouter };
