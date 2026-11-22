// The picture's format, from its first bytes (ITEMS_DFA). The client's Content-Type and
// file name are never trusted: a renamed HTML file or an SVG with a script would pass them.
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** "jpeg", "png", "webp", or null for anything else (GIF, SVG, HEIC, PDF, truncated files). */
function detectImageType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpeg";
  if (buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return "png";
  if (buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP") return "webp";
  return null;
}

module.exports = { detectImageType };
