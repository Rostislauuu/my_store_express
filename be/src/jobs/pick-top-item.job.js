// Daily at 00:00 store time: a new random top item (CRON_DFA 1.4).
const { pickTopItem } = require("../modules/catalog");

module.exports = {
  name: "pick-top-item",
  run: pickTopItem,
};
