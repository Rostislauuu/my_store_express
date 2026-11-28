// The public catalog's read path, through Redis (REDIS_DFA 1.3, ITEMS_DFA 3.4). The cached
// entry is the public JSON without `available`. On a hit, `available` comes from Postgres for
// the ids in the response, in one query by primary key, so stock is never stale. On a miss the
// full queries run and their result already has live stock.
const { catalogCache } = require("./catalog.cache");
const catalogService = require("./catalog.service");
const { toProductDetail, toPublicProduct } = require("./catalog.serializer");

const withoutAvailable = ({ available: _available, ...rest }) => rest;

const instant = (value) => (value instanceof Date ? value.toISOString() : (value ?? ""));

// Readable on purpose: `redis-cli --scan --pattern 'catalog:*'` shows which pages are cached.
// Created dates are normalized instants, so two spellings of one moment share an entry.
const listKey = ({ status, createdFrom, createdTo, sortingParameter, sortingValue, page, pageSize }) =>
  `status=${status}|from=${instant(createdFrom)}|to=${instant(createdTo)}|sort=${sortingParameter}:${sortingValue}|page=${page}|size=${pageSize}`;

async function withLiveStock(items) {
  if (items.length === 0) return items;
  const stock = await catalogService.getLiveStock(items.map((item) => item.id));
  return items.map((item) => ({ ...item, available: stock.get(item.id) ?? 0 }));
}

/**
 * One page of the public list.
 * @returns {Promise<{ items, total, cache: "HIT" | "MISS" | "BYPASS" }>}
 */
async function listPublicCached(query) {
  const { value, cache } = await catalogCache.read(
    "list",
    listKey(query),
    async () => {
      const { products, total } = await catalogService.listProducts(query);
      return { items: products.map((product) => toPublicProduct(product)), total };
    },
    { project: ({ items, total }) => ({ items: items.map(withoutAvailable), total }) },
  );
  if (cache !== "HIT") return { ...value, cache };
  return { items: await withLiveStock(value.items), total: value.total, cache };
}

/**
 * One product page. A missing product throws 404 from the load and is never cached.
 * @returns {Promise<{ product, cache: "HIT" | "MISS" | "BYPASS" }>}
 */
async function getPublicCached(id) {
  const { value, cache } = await catalogCache.read(
    "product",
    String(id),
    async () => toProductDetail(await catalogService.getProduct(id)),
    { project: withoutAvailable },
  );
  if (cache !== "HIT") return { product: value, cache };
  const [product] = await withLiveStock([value]);
  return { product, cache };
}

module.exports = { listPublicCached, getPublicCached };
