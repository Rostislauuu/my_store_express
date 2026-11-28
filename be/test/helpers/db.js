const { QueryTypes } = require("sequelize");

const { sequelize } = require("../../src/models");

// Empties every table between tests. Ids keep counting up (no RESTART IDENTITY), so
// in-memory rate limits keyed by user id never carry over to another test's user.
async function resetDatabase() {
  await sequelize.query(
    `TRUNCATE reservation_items, reservations, cart_items, carts, product_images, products,
              email_outbox, audit_events, auth_tokens, sessions, users, job_runs CASCADE`,
  );
}

function selectOne(sql, replacements) {
  return sequelize.query(sql, { replacements, type: QueryTypes.SELECT }).then(([row]) => row);
}

function selectAll(sql, replacements) {
  return sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
}

// Counts the queries a function sends (SEQ-9: GET /cart must not be N+1).
async function countQueries(fn) {
  const original = sequelize.query;
  let count = 0;
  sequelize.query = function countedQuery(...args) {
    count += 1;
    return original.apply(this, args);
  };
  try {
    await fn();
  } finally {
    sequelize.query = original;
  }
  return count;
}

module.exports = { resetDatabase, selectOne, selectAll, countQueries };
