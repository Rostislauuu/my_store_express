const { catalogConfig } = require("../../config/catalog");

const catalogService = require("./catalog.service");
const { toAvailability, toProductDetail, toPublicProduct, toStaffProduct } = require("./catalog.serializer");

// The two lists share one query. Only the default status and the shape differ.
async function listPage(valid, defaultStatus, options) {
  const query = {
    status: valid.status ?? defaultStatus,
    createdFrom: valid.createdFrom,
    createdTo: valid.createdTo,
    sortingParameter: valid.sortingParameter ?? catalogConfig.defaultSorting.sortingParameter,
    sortingValue: valid.sortingValue ?? catalogConfig.defaultSorting.sortingValue,
    page: valid.page,
    pageSize: valid.pageSize,
  };
  const { products, total } = await catalogService.listProducts(query, options);
  return { products, page: query.page, pageSize: query.pageSize, total };
}

// Customers see what's on sale unless they ask for more.
async function listPublic(req, res) {
  const { products, ...meta } = await listPage(req.valid, "active");
  res.json({ items: products.map((product) => toPublicProduct(product)), ...meta });
}

// Staff see everything unless they filter.
async function listStaff(req, res) {
  const { products, ...meta } = await listPage(req.valid, "all", { withImageCount: true });
  res.json({ items: products.map((product) => toStaffProduct(product)), ...meta });
}

// The product page. idParam has already refused anything that isn't a bigint id.
async function getPublic(req, res) {
  const product = await catalogService.getProduct(req.params.id);
  res.json({ product: toProductDetail(product) });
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
