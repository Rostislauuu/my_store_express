// Turns an uploaded picture into the only bytes we ever serve (ITEMS_DFA, EXP-7): checked by
// its magic bytes, decoded by sharp, turned upright by its EXIF orientation, stripped of every
// piece of metadata (sharp writes none unless asked, so phone GPS never leaves the server),
// and re-encoded to WebP at two sizes. Whatever the upload contained, only pixels survive.
const sharp = require("sharp");

const { detectImageType } = require("./detect-image-type");

class ImageError extends Error {
  /** reason: "UNSUPPORTED_TYPE", "UNREADABLE" or "TOO_MANY_PIXELS". */
  constructor(reason) {
    super(reason);
    this.name = "ImageError";
    this.reason = reason;
  }
}

/**
 * @returns {Promise<{ full: Buffer, thumb: Buffer, width: number, height: number, bytes: number }>}
 *   width, height and bytes describe the full-size variant.
 */
async function processImage(buffer, { maxInputPixels, sizes, quality }) {
  const type = detectImageType(buffer);
  if (!type) throw new ImageError("UNSUPPORTED_TYPE");

  // Reads the header only, so a decompression bomb is refused before anything is decoded.
  let metadata;
  try {
    metadata = await sharp(buffer, { limitInputPixels: false }).metadata();
  } catch {
    throw new ImageError("UNREADABLE");
  }
  // The header must agree with the magic bytes: a PNG signature on something else is refused.
  if (metadata.format !== type || !metadata.width || !metadata.height) throw new ImageError("UNREADABLE");
  if (metadata.width * metadata.height > maxInputPixels) throw new ImageError("TOO_MANY_PIXELS");

  const variant = (size) =>
    sharp(buffer, { limitInputPixels: maxInputPixels, animated: false, failOn: "error" })
      .autoOrient()
      .resize({ width: size, height: size, fit: "inside", withoutEnlargement: true })
      .webp({ quality })
      .toBuffer({ resolveWithObject: true });

  try {
    const [full, thumb] = await Promise.all([variant(sizes.full), variant(sizes.thumb)]);
    return {
      full: full.data,
      thumb: thumb.data,
      width: full.info.width,
      height: full.info.height,
      bytes: full.info.size,
    };
  } catch {
    // A truncated or corrupt file that had a valid header.
    throw new ImageError("UNREADABLE");
  }
}

module.exports = { processImage, ImageError };
