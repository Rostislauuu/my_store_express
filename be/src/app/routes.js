// The /api/v1 route table (SET-3): one router per module.
const { Router } = require("express");

const { adminUsersRouter } = require("../modules/admin-users");
const { authRouter } = require("../modules/auth");
const { cartRouter, reservationsRouter } = require("../modules/cart");
const { catalogRouter, staffProductsRouter } = require("../modules/catalog");

const apiRouter = Router();

apiRouter.use("/auth", authRouter);
apiRouter.use("/admin/users", adminUsersRouter);
apiRouter.use("/products", catalogRouter);
apiRouter.use("/staff/products", staffProductsRouter);
apiRouter.use("/cart", cartRouter);
apiRouter.use("/reservations", reservationsRouter);

module.exports = { apiRouter };
