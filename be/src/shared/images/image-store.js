// Where processed pictures live (ITEMS_DFA). Local disk for now; an S3 store would offer the
// same save and remove, so callers never change. Files are named only by a UUID the server
// generated, so no request can steer a path.
const fs = require("node:fs/promises");
const path = require("node:path");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function assertKey(key) {
  if (!UUID.test(key)) throw new Error(`Invalid image storage key: ${key}`);
}

/** Files go to <rootDir>/products/<key>.webp and <key>-thumb.webp. */
function createLocalImageStore(rootDir) {
  const dir = path.join(rootDir, "products");
  const files = (key) => ({
    full: path.join(dir, `${key}.webp`),
    thumb: path.join(dir, `${key}-thumb.webp`),
  });

  return {
    async save(key, { full, thumb }) {
      assertKey(key);
      await fs.mkdir(dir, { recursive: true });
      const target = files(key);
      // "wx": never overwrite. A clash means a bug, not a second upload.
      await fs.writeFile(target.full, full, { flag: "wx" });
      await fs.writeFile(target.thumb, thumb, { flag: "wx" });
    },

    /** Removes both files. Files already gone are fine. */
    async remove(key) {
      assertKey(key);
      const target = files(key);
      await Promise.all([fs.rm(target.full, { force: true }), fs.rm(target.thumb, { force: true })]);
    },
  };
}

module.exports = { createLocalImageStore };
