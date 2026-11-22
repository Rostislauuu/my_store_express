// The catalog module's public API (ITEMS_DFA). Editing items, and the cart notice on
// discontinue (CART_DFA 3.7), come with the next DFA.
const { catalogRouter } = require("./catalog.routes");
const { staffProductsRouter } = require("./catalog-staff.routes");

module.exports = { catalogRouter, staffProductsRouter };
