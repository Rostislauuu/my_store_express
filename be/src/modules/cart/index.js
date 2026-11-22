// Public API of the cart module. Other modules import from here, never from inner files.
const { deleteForUser, notifyDiscontinued } = require("./cart.service");
const { cartRouter } = require("./cart.routes");
const { reservationsRouter } = require("./checkout.routes");

module.exports = { cartRouter, reservationsRouter, notifyDiscontinued, deleteForUser };
