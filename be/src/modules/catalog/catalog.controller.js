const { catalogConfig } = require("../../config/catalog");

const { getPublicCached, listPublicCached } = require("./catalog.public");
const catalogService = require("./catalog.service");
const { toAvailability, toStaffProduct } = require("./catalog.serializer");

// The two lists share one query. Only the default status and the shape differ.
function listQuery(valid, defaultStatus) {
  return {
    status: valid.status ?? defaultStatus,
    createdFrom: valid.createdFrom,
    createdTo: valid.createdTo,
    sortingParameter: valid.sortingParameter ?? catalogConfig.defaultSorting.sortingParameter,
    sortingValue: valid.sortingValue ?? catalogConfig.defaultSorting.sortingValue,
    page: valid.page,
    pageSize: valid.pageSize,
  };
}

// Customers see what's on sale unless they ask for more. Served through Redis (REDIS_DFA):
// X-Cache says whether this answer came from the cache.
async function listPublic(req, res) {
  const query = listQuery(req.valid, "active");
  const { items, total, cache } = await listPublicCached(query);
  res.set("X-Cache", cache);
  res.json({ items, page: query.page, pageSize: query.pageSize, total });
}

// Staff see everything unless they filter. Never cached: stock and picture counts must be exact.
async function listStaff(req, res) {
  const query = listQuery(req.valid, "all");
  const { products, total } = await catalogService.listProducts(query, { withImageCount: true });
  res.json({ items: products.map((product) => toStaffProduct(product)), page: query.page, pageSize: query.pageSize, total });
}

// The product page. idParam has already refused anything that isn't a bigint id.
async function getPublic(req, res) {
  const { product, cache } = await getPublicCached(req.params.id);
  res.set("X-Cache", cache);
  res.json({ product });
}

async function getAvailability(req, res) {
  const product = await catalogService.getAvailability(req.params.id);
  res.json(toAvailability(product));
}

async function create(req, res) {
  const { product, images } = await catalogService.createProduct(req.user, req.valid, req.files ?? [], req);
  res.status(201).json({ product: toStaffProduct(product, { images }) });
}

module.exports = { listPublic, listStaff, getPublic, getAvailability, create };
