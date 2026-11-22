// Public URLs of a product picture, built when serialized (ITEMS_DFA). Absolute, because fe
// runs on another origin; from UPLOADS_PUBLIC_URL, so moving to a CDN is one setting.
// Shared by the catalog and the cart: cart → catalog would close a module cycle.
const { env } = require("../../config/env");

function productImageUrls(storageKey) {
  const base = `${env.uploads.publicUrl}/products/${storageKey}`;
  return { url: `${base}.webp`, thumbUrl: `${base}-thumb.webp` };
}

/** The API's picture object: { url, thumbUrl, width, height }, plus id when asked. */
function toProductImage(image, { withId = false } = {}) {
  return {
    ...(withId ? { id: Number(image.id) } : {}),
    ...productImageUrls(image.storageKey),
    width: image.width,
    height: image.height,
  };
}

module.exports = { productImageUrls, toProductImage };
