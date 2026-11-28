// The catalog (ITEMS_DFA section 4.3): listing products, and creating one with its pictures.
// Stock columns belong to the reservations module once a product exists; this module only
// sets the starting stock.
const { randomUUID } = require("node:crypto");

const { Op, QueryTypes, UniqueConstraintError } = require("sequelize");

const { catalogConfig } = require("../../config/catalog");
const { Product, ProductImage, sequelize } = require("../../models");
const { notFound, validationFailed } = require("../../shared/app-error");
const { createLocalImageStore } = require("../../shared/images/image-store");
const { ImageError, processImage } = require("../../shared/images/process-image");
const { logger } = require("../../shared/logger");
const { recordAudit } = require("../audit");

const { invalidateCatalog } = require("./catalog.cache");
const errors = require("./catalog.errors");

const imageStore = createLocalImageStore(catalogConfig.uploadsDir);

// sortingParameter → model attribute. The validator only lets these names through, and the
// map is the second guard: the client names a column but never sends SQL.
const SORTING_COLUMNS = { createdAt: "createdAt", price: "price" };

// id breaks ties in the same direction, so a page boundary never shows a product twice or skips one.
const orderFor = (sortingParameter, sortingValue) => [
  [SORTING_COLUMNS[sortingParameter], sortingValue],
  ["id", sortingValue],
];

// Staff see how many pictures each item has. A correlated count, so the list stays one
// row per product with no GROUP BY.
const IMAGE_COUNT = [
  sequelize.literal('(SELECT count(*)::int FROM product_images AS pi WHERE pi.product_id = "Product"."id")'),
  "imageCount",
];

/**
 * One page of products, newest first by default. Two queries whatever the page size
 * (SEQ-6, SEQ-8): the page with each cover joined in, and the count.
 * createdFrom is inclusive and createdTo exclusive, both instants.
 */
async function listProducts(
  { status, createdFrom, createdTo, sortingParameter, sortingValue, page, pageSize },
  { withImageCount = false } = {},
) {
  const where = {};
  if (status !== "all") where.status = status;
  if (createdFrom || createdTo) {
    where.createdAt = {
      ...(createdFrom && { [Op.gte]: createdFrom }),
      ...(createdTo && { [Op.lt]: createdTo }),
    };
  }

  const { rows, count } = await Product.findAndCountAll({
    where,
    attributes: withImageCount ? { include: [IMAGE_COUNT] } : undefined,
    include: [{ model: ProductImage, as: "cover" }],
    order: orderFor(sortingParameter, sortingValue),
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  return { products: rows, total: count };
}

const IMAGE_MESSAGES = {
  UNSUPPORTED_TYPE: "use a JPEG, PNG or WebP picture.",
  UNREADABLE: "this file couldn't be read as a picture.",
  TOO_MANY_PIXELS: `this picture is too large to process (over ${catalogConfig.maxInputPixels / 1_000_000} megapixels).`,
};

// The client's file name, only to say which file was refused. Never stored or logged.
const displayName = (file) =>
  (file.originalname ?? "").replace(/[\p{Cc}\p{Cf}]/gu, "").slice(0, 80) || "A picture";

/**
 * Checks and processes every picture before anything is written, one at a time to bound
 * memory. Every refused file is reported at once, one message each, on the images field.
 */
async function prepareImages(files) {
  const prepared = [];
  const problems = [];
  for (const file of files) {
    try {
      const image = await processImage(file.buffer, {
        maxInputPixels: catalogConfig.maxInputPixels,
        sizes: catalogConfig.sizes,
        quality: catalogConfig.webpQuality,
      });
      prepared.push({ ...image, key: randomUUID() });
    } catch (error) {
      if (!(error instanceof ImageError)) throw error;
      problems.push({ field: "images", message: `${displayName(file)}: ${IMAGE_MESSAGES[error.reason]}` });
    }
  }
  if (problems.length > 0) throw validationFailed(problems);
  return prepared;
}

async function removeImagesQuietly(keys) {
  for (const key of keys) {
    try {
      await imageStore.remove(key);
    } catch (error) {
      // Orphaned files are harmless: no row points to them.
      logger.warn(`Couldn't remove picture ${key}: ${error.message}`);
    }
  }
}

const isNameTaken = (error) =>
  error instanceof UniqueConstraintError && (error.parent?.constraint ?? error.original?.constraint) === "products_name_lower_key";

/**
 * Creates an active product with its pictures, all or nothing (ITEMS_DFA 3.2). Pictures are
 * processed first (a bad file costs no write), then written to disk, then the product, its
 * picture rows and the audit event go in one transaction. Any failure removes the files.
 * @returns {Promise<{ product, images }>} images in position order; images[0] is the cover.
 */
async function createProduct(actor, { name, description = "", priceCents, onHand }, files, req) {
  const startedAt = Date.now();
  const prepared = await prepareImages(files);

  const saved = [];
  try {
    for (const image of prepared) {
      await imageStore.save(image.key, image);
      saved.push(image.key);
    }

    const result = await sequelize.transaction(async (transaction) => {
      // The public list changes (REDIS_DFA). Runs only if the commit succeeds.
      transaction.afterCommit(invalidateCatalog);
      const product = await Product.create(
        { name, description, price: priceCents, onHand, reserved: 0, status: "active" },
        { transaction },
      );
      const images = await ProductImage.bulkCreate(
        prepared.map((image, position) => ({
          productId: product.id,
          position,
          storageKey: image.key,
          width: image.width,
          height: image.height,
          bytes: image.bytes,
        })),
        { transaction, returning: true },
      );
      await recordAudit("product_created", {
        actorId: actor.id,
        req,
        metadata: { productId: Number(product.id), name: product.name, imageCount: images.length },
        transaction,
      });
      return { product, images };
    });

    logger.info(
      `Product created id=${result.product.id} images=${result.images.length} ms=${Date.now() - startedAt} by=${actor.id}`,
    );
    return result;
  } catch (error) {
    await removeImagesQuietly(saved);
    if (isNameTaken(error)) throw errors.nameTaken();
    throw error;
  }
}

/**
 * One product for its page (FE-5), with every picture in position order (images[0] is the
 * cover), in one query. Any status: a discontinued product's page still opens and says so.
 */
async function getProduct(id) {
  const product = await Product.findByPk(id, {
    include: [{ model: ProductImage, as: "images" }],
    order: [[{ model: ProductImage, as: "images" }, "position", "ASC"]],
  });
  if (!product) throw notFound("Product not found.");
  return product;
}

/**
 * Live stock and price for one product (CART_DFA 7): read from Postgres on every call, never
 * from a cache, so a product page can refetch it as often as it needs.
 */
async function getAvailability(id) {
  const product = await Product.findByPk(id, { attributes: ["id", "status", "price", "onHand", "reserved"] });
  if (!product) throw notFound("Product not found.");
  return product;
}

/**
 * Live stock for cached catalog entries (REDIS_DFA 1.3): one query by primary key, so a
 * cached page never shows a stale `available`.
 * @param {number[]} ids
 * @returns {Promise<Map<number, number>>} product id → on_hand - reserved
 */
async function getLiveStock(ids) {
  const rows = await Product.findAll({ where: { id: ids }, attributes: ["id", "onHand", "reserved"] });
  return new Map(rows.map((product) => [Number(product.id), product.availableQuantity]));
}

/**
 * The pick-top-item job (CRON_DFA 1.4): makes a random active, in-stock product the one top
 * item. The current top item is never picked again, so the badge moves whenever another
 * product qualifies. Two UPDATEs, not one: Postgres checks products_one_top_idx row by row,
 * so a single `SET is_top = (id = :chosen)` can see two top rows half-way through. Both run in
 * one transaction, so other sessions see the old top item or the new one, never two or none.
 * A transaction-level advisory lock makes concurrent picks queue (the job runner already
 * prevents that, but the function stays safe on its own).
 * @returns {Promise<{ items: number, details: object }>} for the job's job_runs row.
 */
async function pickTopItem() {
  return sequelize.transaction(async (transaction) => {
    const select = (sql) => sequelize.query(sql, { type: QueryTypes.SELECT, transaction });
    // One pick at a time, until this transaction ends. Locking the current top row isn't
    // enough: when there's no top item there's no row to lock, and two picks would each set one.
    await select("SELECT pg_advisory_xact_lock(hashtextextended('catalog:pick-top-item', 0))");
    const [current] = await select("SELECT id FROM products WHERE is_top");
    const [chosen] = await select(`
      SELECT id, name
      FROM   products
      WHERE  status = 'active' AND on_hand > reserved AND NOT is_top
      ORDER  BY random()
      LIMIT  1
    `);
    const previousProductId = current ? Number(current.id) : null;
    if (!chosen) {
      return { items: 0, details: { reason: "no_candidate", productId: previousProductId } };
    }

    const productId = Number(chosen.id);
    // isTop moves on two cached products and on every cached list (REDIS_DFA, CRON_DFA).
    transaction.afterCommit(invalidateCatalog);
    await sequelize.query("UPDATE products SET is_top = false, updated_at = now() WHERE is_top", { transaction });
    await sequelize.query("UPDATE products SET is_top = true, updated_at = now() WHERE id = :productId", {
      replacements: { productId },
      transaction,
    });
    await recordAudit("top_item_changed", {
      metadata: { productId, previousProductId, name: chosen.name },
      transaction,
    });
    return { items: 1, details: { productId, previousProductId, name: chosen.name } };
  });
}

module.exports = { listProducts, getProduct, getAvailability, getLiveStock, createProduct, pickTopItem };
