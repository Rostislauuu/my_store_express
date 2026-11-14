// The /api/v1 route table (SET-3): one router per module.
const { Router } = require("express");

const { adminUsersRouter } = require("../modules/admin-users");
const { authRouter } = require("../modules/auth");

const apiRouter = Router();

apiRouter.use("/auth", authRouter);
apiRouter.use("/admin/users", adminUsersRouter);
// M2: apiRouter.use("/products", catalogRouter);
// M5: apiRouter.use("/cart", cartRouter); apiRouter.use("/reservations", reservationsRouter);

module.exports = { apiRouter };
