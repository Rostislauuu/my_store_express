// JSON shapes from ITEMS_DFA section 7. Ids as numbers (pg returns bigint as a string),
// prices in cents, picture URLs absolute.
const { toProductImage } = require("../../shared/images/image-urls");

/** What anyone may see. No on_hand or reserved: only what's left to buy. */
function toPublicProduct(product, { cover = product.cover } = {}) {
  return {
    id: Number(product.id),
    name: product.name,
    priceCents: product.price,
    status: product.status,
    isTop: product.isTop,
    available: product.availableQuantity,
    image: cover ? toProductImage(cover) : null,
    createdAt: product.createdAt.toISOString(),
  };
}

/**
 * The staff view: stock in full. images (every picture, with ids) only when the caller has
 * them, as after a create; the list carries the cover and imageCount instead.
 */
function toStaffProduct(product, { images } = {}) {
  const view = {
    ...toPublicProduct(product, images ? { cover: images[0] } : {}),
    description: product.description,
    onHand: product.onHand,
    reserved: product.reserved,
    imageCount: images ? images.length : Number(product.get("imageCount") ?? 0),
    updatedAt: product.updatedAt.toISOString(),
  };
  if (images) view.images = images.map((image) => toProductImage(image, { withId: true }));
  return view;
}

/**
 * The product page (FE-5): the public view, plus the description and every picture in order.
 * The first picture is the cover, so it's also image. Still no on_hand or reserved.
 */
function toProductDetail(product) {
  const images = product.images ?? [];
  return {
    ...toPublicProduct(product, { cover: images[0] ?? null }),
    description: product.description,
    images: images.map((image) => toProductImage(image)),
  };
}

/** GET /products/:id/availability (CART_DFA 7): what can be bought right now, at what price. */
function toAvailability(product) {
  return {
    productId: Number(product.id),
    status: product.status,
    priceCents: product.price,
    available: product.availableQuantity,
  };
}

module.exports = { toPublicProduct, toStaffProduct, toProductDetail, toAvailability };
