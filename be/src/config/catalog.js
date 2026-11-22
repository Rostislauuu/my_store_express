// Catalog constants from ITEMS_DFA.md. Plain values, so tests can override them.
const { env } = require("./env");

const MINUTE = 60 * 1000;

const catalogConfig = {
  uploadsDir: env.uploads.dir,
  uploadsPublicUrl: env.uploads.publicUrl,

  // Pictures per item, and the CHECK on product_images.position (0 to 4).
  maxImages: 5,
  maxImageBytes: 5 * 1024 * 1024,
  // Decompression bombs: a small file that decodes to gigapixels is refused.
  maxInputPixels: 40_000_000,
  // Longest side, in pixels. Never enlarged.
  sizes: { full: 1600, thumb: 400 },
  webpQuality: 82,

  maxNameLength: 120,
  maxDescriptionLength: 2000,
  // In cents. A $0 price is almost always a typo, and there are no free items.
  minPriceCents: 1,
  maxPriceCents: 10_000_000,
  maxOnHand: 100_000,

  pageSize: { fallback: 20, max: 50 },
  statuses: ["active", "discontinued"],
  // "all" is a filter value, not a status.
  statusFilters: ["active", "discontinued", "all"],
  // Sorting (querySorting in middleware/fields.js): what a list can be sorted by, and the
  // default, newest first. A missing half takes its own default.
  sortingParameters: ["createdAt", "price"],
  defaultSorting: { sortingParameter: "createdAt", sortingValue: "DESC" },

  // Per user: creating an item buffers up to 25 MB and runs sharp.
  createRateLimit: { windowMs: 15 * MINUTE, limit: 30 },
};

module.exports = { catalogConfig };
