// [TEST-8] Test data builders. Rows are created directly, not through the API, so each
// test states only what it's about. Faker fills in what a test doesn't care about.
//
// The seed is fixed, so a failure reproduces with the same names and emails. Try other
// data with FAKER_SEED=123 npm test.
const { faker } = require("@faker-js/faker");

const { AuthToken, Cart, CartItem, Product, Reservation, User, sequelize } = require("../../src/models");
const { createToken } = require("../../src/shared/auth/random-token");
const { reserveCart } = require("../../src/modules/reservations");

faker.seed(Number(process.env.FAKER_SEED ?? 12));

// Faker can repeat itself; a counter in the address keeps every email unique.
let sequence = 0;
const next = () => {
  sequence += 1;
  return sequence;
};

/** A unique, lowercase address at example.com, which never receives mail. */
function fakeEmail() {
  const local = faker.internet.username().toLowerCase().replace(/[^a-z0-9._-]/g, "");
  return `${local || "user"}.${next()}@example.com`;
}

/**
 * A verified customer. No password unless given (hashing is slow, and most tests don't
 * log in). Pass role: "staff" or "admin", or emailVerifiedAt: null for an unverified one.
 */
function createUser(overrides = {}) {
  return User.create({
    email: fakeEmail(),
    name: faker.person.fullName(),
    passwordHash: overrides.password ? undefined : "not-a-real-hash",
    emailVerifiedAt: new Date(),
    ...overrides,
  });
}

function createUsers(count, overrides = {}) {
  return Promise.all(Array.from({ length: count }, () => createUser(overrides)));
}

/** price is in cents. The description stays empty unless given, as items created without one are. */
function createProduct({
  price = 5000,
  onHand = 10,
  reserved = 0,
  status = "active",
  name,
  description = "",
  isTop = false,
} = {}) {
  return Product.create({
    name: name ?? faker.commerce.productName(),
    price,
    onHand,
    reserved,
    status,
    description,
    isTop,
  });
}

/** A cart line, as if the customer had added it at lastSeenPrice. */
async function addLine(user, product, quantity, { lastSeenPrice = product.price } = {}) {
  const [cart] = await Cart.findOrCreate({ where: { userId: user.id } });
  return CartItem.create({ cartId: cart.id, productId: product.id, quantity, lastSeenPrice });
}

/** A pending hold straight from the PoC, outside any cart. */
function hold(user, items) {
  return sequelize.transaction((transaction) =>
    reserveCart(
      {
        userId: user.id,
        items: items.map(({ product, quantity = 1, expectedPriceCents = product.price }) => ({
          productId: product.id,
          quantity,
          expectedPriceCents,
        })),
      },
      { transaction },
    ),
  );
}

/** Moves a hold's expiry into the past, as if 15 minutes had gone by. */
function expire(reservationId) {
  return Reservation.update(
    { expiresAt: sequelize.literal("now() - interval '1 second'") },
    { where: { id: reservationId } },
  );
}

/**
 * A one-time email token (verify, reset, change), as the email link would carry it.
 * Returns { token, row }. expiresInMinutes below zero makes an expired one.
 */
async function createAuthToken(user, purpose, { newEmail = null, expiresInMinutes = 60, consumedAt = null } = {}) {
  const { token, hash } = createToken();
  const row = await AuthToken.create({
    userId: user.id,
    purpose,
    tokenHash: hash,
    newEmail,
    consumedAt,
    expiresAt: new Date(Date.now() + expiresInMinutes * 60 * 1000),
  });
  return { token, row };
}

const reload = (product) => Product.findByPk(product.id);

/** The body checkout expects: every line as it's shown. */
const checkoutBody = (lines) => ({
  items: lines.map(({ product, quantity = 1, expectedPriceCents = product.price }) => ({
    productId: Number(product.id),
    quantity,
    expectedPriceCents,
  })),
});

module.exports = {
  faker,
  fakeEmail,
  createUser,
  createUsers,
  createProduct,
  addLine,
  hold,
  expire,
  createAuthToken,
  reload,
  checkoutBody,
};
