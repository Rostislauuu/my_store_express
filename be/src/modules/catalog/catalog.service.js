// The catalog (ITEMS_DFA section 4.3): listing products, and creating one with its pictures.
// Stock columns belong to the reservations module once a product exists; this module only
// sets the starting stock.
const { randomUUID } = require("node:crypto");

const { Op, UniqueConstraintError } = require("sequelize");

const { catalogConfig } = require("../../config/catalog");
const { Product, ProductImage, sequelize } = require("../../models");
const { notFound, validationFailed } = require("../../shared/app-error");
const { createLocalImageStore } = require("../../shared/images/image-store");
const { ImageError, processImage } = require("../../shared/images/process-image");
const { logger } = require("../../shared/logger");
const { recordAudit } = require("../audit");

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

module.exports = { listProducts, getProduct, getAvailability, createProduct };
