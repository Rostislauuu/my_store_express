// [CRON-2] The pick-top-item job (CRON_DFA 1.4): one random active, in-stock product becomes
// the only top item, and products_one_top_idx keeps it that way whatever runs.
const { UniqueConstraintError } = require("sequelize");

const { AuditEvent, Product, sequelize } = require("../../src/models");
const { pickTopItem } = require("../../src/modules/catalog");
const { createProduct } = require("../factories");
const { resetDatabase, selectAll } = require("../helpers/db");

const topIds = async () => (await selectAll("SELECT id FROM products WHERE is_top")).map((row) => Number(row.id));

describe("pick-top-item [CRON-2]", () => {
  beforeEach(async () => {
    await resetDatabase();
  });

  it("makes exactly one candidate the top item, never the previous one, and records it", async () => {
    const previous = await createProduct({ name: "Desk lamp", isTop: true });
    const mug = await createProduct({ name: "Mug" });
    const tote = await createProduct({ name: "Tote" });

    const result = await pickTopItem();

    const [top] = await topIds();
    expect(await topIds()).to.have.length(1);
    expect([Number(mug.id), Number(tote.id)]).to.include(top);
    expect(result).to.deep.equal({
      items: 1,
      details: { productId: top, previousProductId: Number(previous.id), name: top === Number(mug.id) ? "Mug" : "Tote" },
    });
    const audit = await AuditEvent.findAll({ where: { type: "top_item_changed" } });
    expect(audit).to.have.length(1);
    expect(audit[0]).to.include({ userId: null, actorUserId: null });
    expect(audit[0].metadata).to.deep.equal(result.details);
  });

  it("never picks a discontinued or sold-out product, counting units held in checkouts", async () => {
    await createProduct({ name: "Poster", status: "discontinued" });
    await createProduct({ name: "Pencil", onHand: 0 });
    await createProduct({ name: "Held", onHand: 2, reserved: 2 });
    const lamp = await createProduct({ name: "Lamp", onHand: 2, reserved: 1 });

    for (let i = 0; i < 5; i += 1) {
      await Product.update({ isTop: false }, { where: {} });
      await pickTopItem();
      expect(await topIds()).to.deep.equal([Number(lamp.id)]);
    }
  });

  it("changes nothing when no other product qualifies, and says why", async () => {
    const only = await createProduct({ name: "Only one", isTop: true });
    await createProduct({ name: "Sold out", onHand: 0 });

    const result = await pickTopItem();

    expect(result).to.deep.equal({ items: 0, details: { reason: "no_candidate", productId: Number(only.id) } });
    expect(await topIds()).to.deep.equal([Number(only.id)]);
    expect(await AuditEvent.count()).to.equal(0);
  });

  it("picks one when there's no top item yet, and reports no previous one", async () => {
    const lamp = await createProduct({ name: "Lamp" });

    const result = await pickTopItem();

    expect(result.details).to.include({ productId: Number(lamp.id), previousProductId: null });
  });

  it("is random: over 40 runs with three candidates, each one is picked", async () => {
    const products = await Promise.all(["A", "B", "C"].map((name) => createProduct({ name })));
    const picked = new Set();

    for (let i = 0; i < 40; i += 1) picked.add((await pickTopItem()).details.productId);

    expect([...picked].sort()).to.deep.equal(products.map((product) => Number(product.id)).sort());
  });

  it("two picks at once still leave exactly one top item", async () => {
    await Promise.all(["A", "B", "C", "D"].map((name) => createProduct({ name })));

    const results = await Promise.all([pickTopItem(), pickTopItem(), pickTopItem()]);

    expect(results.every((result) => result.items === 1)).to.equal(true);
    expect(await topIds()).to.have.length(1);
  });

  it("products_one_top_idx refuses a second top item, and one statement swapping them [SEQ-19]", async () => {
    // The new top row comes first in the table, so one statement reaches it before the old one.
    const mug = await createProduct({ name: "Mug" });
    const lamp = await createProduct({ name: "Lamp", isTop: true });

    const violatesOneTop = (error) =>
      error instanceof UniqueConstraintError && error.parent?.constraint === "products_one_top_idx";

    await expect(mug.update({ isTop: true })).rejects.toSatisfy(violatesOneTop);
    // Why pickTopItem uses two UPDATEs: uniqueness is checked row by row, not per statement.
    await expect(
      sequelize.query("UPDATE products SET is_top = (id = :id) WHERE is_top OR id = :id", {
        replacements: { id: mug.id },
      }),
    ).rejects.toSatisfy(violatesOneTop);
    expect(await topIds()).to.deep.equal([Number(lamp.id)]);
  });

  it("a reader in another session sees the old top item until the pick commits", async () => {
    const lamp = await createProduct({ name: "Lamp", isTop: true });
    const mug = await createProduct({ name: "Mug" });

    await sequelize.transaction(async (transaction) => {
      await sequelize.query("UPDATE products SET is_top = false WHERE is_top", { transaction });
      await sequelize.query("UPDATE products SET is_top = true WHERE id = :id", { replacements: { id: mug.id }, transaction });
      // Outside the transaction: still the old one, never none and never two.
      expect(await topIds()).to.deep.equal([Number(lamp.id)]);
    });

    expect(await topIds()).to.deep.equal([Number(mug.id)]);
  });
});
