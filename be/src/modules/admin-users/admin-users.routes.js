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

adminUsersRouter.get("/", validate(rules.listUsersRules), controller.list);
adminUsersRouter.patch("/:id/role", idParam("id"), validate(rules.changeRoleRules), controller.changeRole);

module.exports = { adminUsersRouter };
