// Prices are integer cents everywhere. This turns them into text for messages.
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });

const formatCents = (cents) => usd.format(cents / 100);

module.exports = { formatCents };
