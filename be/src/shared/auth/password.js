// Argon2id hashing behind one interface (AUTH_DFA 4.2). If argon2's native build
// ever fails on a platform, swap the body for crypto.scrypt without touching callers.
const argon2 = require("argon2");

const { authConfig } = require("../../config/auth");

const options = { type: argon2.argon2id, ...authConfig.argon2 };

const hashPassword = (plain) => argon2.hash(plain, options);

// A malformed hash counts as a mismatch instead of a 500.
async function verifyPassword(hash, plain) {
  if (!hash || typeof plain !== "string") return false;
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

const needsRehash = (hash) => argon2.needsRehash(hash, options);

// Login verifies unknown emails against this, so both paths take the same time.
let dummyHash;
const getDummyHash = () => {
  dummyHash ??= hashPassword("dummy-password-for-equal-timing");
  return dummyHash;
};

module.exports = { hashPassword, verifyPassword, needsRehash, getDummyHash };
