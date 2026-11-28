// npm run bench:seed -w be -- [count]    adds `count` bench products (default 20,000)
// npm run bench:seed -w be -- --remove   deletes them again
//
// A fixed data set for the catalog benchmark (REDIS_DFA, REDIS-3): every value is derived from
// the row number, so the "before Redis" and "after Redis" runs read exactly the same rows.
// Each product gets a cover row, so the list's cover join does real work. The cover files
// don't exist (pictures 404 in fe), which is why the set is removed after measuring.
const { sequelize } = require("../src/models");

const PREFIX = "Bench item ";

async function seed(count) {
  await remove();
  await sequelize.transaction(async (transaction) => {
    await sequelize.query(
      `
      INSERT INTO products (name, description, price, status, on_hand, reserved, created_at, updated_at)
      SELECT :prefix || lpad(i::text, 6, '0'),
             'A product that exists only for the catalog benchmark.',
             100 + (i * 7919) % 99900,
             CASE WHEN i % 10 = 0 THEN 'discontinued' ELSE 'active' END,
             i % 51,
             0,
             timestamptz '2026-01-01 00:00:00+00' + i * interval '23 minutes',
             timestamptz '2026-01-01 00:00:00+00' + i * interval '23 minutes'
      FROM   generate_series(1, :count) AS i
      `,
      { replacements: { prefix: PREFIX, count }, transaction },
    );
    await sequelize.query(
      `
      INSERT INTO product_images (product_id, position, storage_key, width, height, bytes)
      SELECT id, 0, gen_random_uuid(), 1600, 1200, 120000
      FROM   products
      WHERE  name LIKE :pattern
      `,
      { replacements: { pattern: `${PREFIX}%` }, transaction },
    );
  });
  await sequelize.query("ANALYZE products; ANALYZE product_images;");
  console.log(`Added ${count} bench products, each with a cover row.`);
}

async function remove() {
  // Pictures cascade. Bench products are never put in carts, so nothing RESTRICTs the delete.
  const [, result] = await sequelize.query("DELETE FROM products WHERE name LIKE :pattern", {
    replacements: { pattern: `${PREFIX}%` },
  });
  const removed = result?.rowCount ?? 0;
  if (removed > 0) console.log(`Removed ${removed} bench products.`);
}

async function main() {
  const arg = process.argv[2];
  try {
    if (arg === "--remove") await remove();
    else {
      const count = arg === undefined ? 20_000 : Number(arg);
      if (!Number.isInteger(count) || count < 1 || count > 200_000) {
        throw new Error("count must be a whole number from 1 to 200,000");
      }
      await seed(count);
    }
  } catch (error) {
    console.error(error.message || error);
    process.exitCode = 1;
  }
  await sequelize.close();
}

main();
