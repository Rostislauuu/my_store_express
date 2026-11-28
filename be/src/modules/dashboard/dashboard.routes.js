// GET /staff/dashboard: the staff operations page (REDIS_DFA 4.3, EXP-9), rendered with EJS by
// be. Outside /api/v1 and not in OpenAPI, because it's HTML, not part of fe's JSON contract.
// The access cookie's path is "/", so staff signed in to fe on this host open it with the
// same session.
const { Router } = require("express");

const { noStore } = require("../../middleware/no-store");
const { requireAuth } = require("../../middleware/require-auth");
const { requireRole } = require("../../middleware/require-role");

const controller = require("./dashboard.controller");

const dashboardRouter = Router();

dashboardRouter.get("/", noStore, requireAuth, requireRole("staff"), controller.show);
dashboardRouter.use(controller.denied);

module.exports = { dashboardRouter };
