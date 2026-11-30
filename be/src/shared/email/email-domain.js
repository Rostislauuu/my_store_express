// Can this address's domain receive email at all? A DNS check, not proof of a mailbox.
//
// What it catches: typos and made-up domains (gmial.con, asdf.qwe), and domains that
// publish a "null MX" (RFC 7505) to say they never accept mail, such as example.com.
// What it can't catch: a non-existent mailbox at a real domain (nobody123@gmail.com).
// Only the verification email proves that, which is why email_verified_at exists.
//
// It fails open: a DNS timeout or server error accepts the address, because an outage
// at our resolver must not block sign-ups.
const { Resolver } = require("node:dns").promises;

const resolver = new Resolver({ timeout: 2000, tries: 2 });

const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 1000;
const cache = new Map();

// c-ares codes that mean "the DNS answered, and there's nothing there".
const NO_SUCH_DOMAIN = "ENOTFOUND";
const NO_RECORDS = "ENODATA";

async function hasAddressRecord(domain) {
  for (const lookup of [() => resolver.resolve4(domain), () => resolver.resolve6(domain)]) {
    try {
      if ((await lookup()).length > 0) return true;
    } catch (error) {
      if (error.code !== NO_RECORDS && error.code !== NO_SUCH_DOMAIN) throw error;
    }
  }
  return false;
}

async function lookupDomain(domain) {
  try {
    const records = await resolver.resolveMx(domain);
    // Null MX: a single record whose exchange is "." (Node reports it as "").
    if (records.length === 1 && records[0].exchange === "") {
      return { deliverable: false, reason: "NULL_MX" };
    }
    if (records.length > 0) return { deliverable: true, reason: "MX" };
  } catch (error) {
    if (error.code === NO_SUCH_DOMAIN) return { deliverable: false, reason: "NO_DOMAIN" };
    if (error.code !== NO_RECORDS) return { deliverable: true, reason: "LOOKUP_FAILED" };
  }

  // No MX record: RFC 5321 falls back to the domain's own A or AAAA record.
  try {
    return (await hasAddressRecord(domain))
      ? { deliverable: true, reason: "IMPLICIT_MX" }
      : { deliverable: false, reason: "NO_MAIL_SERVER" };
  } catch {
    return { deliverable: true, reason: "LOOKUP_FAILED" };
  }
}

async function checkEmailDomain(email) {
  const domain = email.slice(email.lastIndexOf("@") + 1).toLowerCase();

  const cached = cache.get(domain);
  if (cached && cached.expiresAt > Date.now()) return cached.result;

  const result = await lookupDomain(domain);
  // Lookup failures aren't cached, so the next request tries again.
  if (result.reason !== "LOOKUP_FAILED") {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
    cache.set(domain, { result, expiresAt: Date.now() + CACHE_TTL_MS });
  }
  return result;
}

// Names reserved so they never receive email (RFC 2606, RFC 6761, and .local for mDNS, RFC 6762).
// The seeded accounts use @my-store.local and the test factories @example.com on purpose.
const RESERVED_TLDS = new Set(["test", "example", "invalid", "localhost", "local"]);
const RESERVED_DOMAINS = ["example.com", "example.net", "example.org"];

/** @returns {string | null} the reserved domain of this address, or null for any other */
function reservedEmailDomain(email) {
  const domain = String(email).slice(String(email).lastIndexOf("@") + 1).toLowerCase().replace(/\.$/, "");
  const tld = domain.slice(domain.lastIndexOf(".") + 1);
  const reserved = RESERVED_TLDS.has(tld) || RESERVED_DOMAINS.some((name) => domain === name || domain.endsWith(`.${name}`));
  return reserved ? domain : null;
}

module.exports = { checkEmailDomain, reservedEmailDomain };
