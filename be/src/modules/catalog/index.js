// The catalog module's public API (ITEMS_DFA). Editing items, and the cart notice on
// discontinue (CART_DFA 3.7), come with the next DFA.
// pickTopItem is for the worker's pick-top-item job (CRON_DFA); invalidateCatalog for
// `npm run cache:clear` (REDIS_DFA).
const { invalidateCatalog } = require("./catalog.cache");
const { catalogRouter } = require("./catalog.routes");
const { pickTopItem } = require("./catalog.service");
const { staffProductsRouter } = require("./catalog-staff.routes");

module.exports = { catalogRouter, staffProductsRouter, pickTopItem, invalidateCatalog };
