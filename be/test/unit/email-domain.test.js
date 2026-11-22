// [TEST-4.2] checkEmailDomain() with Node's DNS resolver stubbed: every answer the real
// DNS can give, without a network, plus the 10-minute cache under fake timers.
// The module builds one Resolver at load, so the stubs go on Resolver.prototype.
const { Resolver } = require("node:dns").promises;

const { checkEmailDomain } = require("../../src/shared/email/email-domain");

const dnsError = (code) => Object.assign(new Error(`queryMx ${code}`), { code });

// The cache is per process and keyed by domain, so every test uses its own.
let n = 0;
const domain = () => `domain-${(n += 1)}.test`;

describe("checkEmailDomain() [TEST-4.2]", () => {
  let resolveMx;
  let resolve4;
  let resolve6;

  beforeEach(() => {
    resolveMx = vi.spyOn(Resolver.prototype, "resolveMx");
    resolve4 = vi.spyOn(Resolver.prototype, "resolve4").mockResolvedValue([]);
    resolve6 = vi.spyOn(Resolver.prototype, "resolve6").mockResolvedValue([]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("deliverable with an MX record, and the domain is lowercased", async () => {
    resolveMx.mockResolvedValue([{ exchange: "mx.example.net", priority: 10 }]);
    const name = domain();

    expect(await checkEmailDomain(`ana@${name.toUpperCase()}`)).to.deep.equal({ deliverable: true, reason: "MX" });
    expect(resolveMx).toHaveBeenCalledWith(name);
  });

  it('not deliverable with a null MX (a single record whose exchange is ".", RFC 7505)', async () => {
    resolveMx.mockResolvedValue([{ exchange: "", priority: 0 }]);
    expect(await checkEmailDomain(`ana@${domain()}`)).to.deep.equal({ deliverable: false, reason: "NULL_MX" });
  });

  it("not deliverable when the domain doesn't exist", async () => {
    resolveMx.mockRejectedValue(dnsError("ENOTFOUND"));
    expect(await checkEmailDomain(`ana@${domain()}`)).to.deep.equal({ deliverable: false, reason: "NO_DOMAIN" });
  });

  it("no MX: falls back to an A or AAAA record (implicit MX, RFC 5321)", async () => {
    resolveMx.mockRejectedValue(dnsError("ENODATA"));
    resolve4.mockRejectedValue(dnsError("ENODATA"));
    resolve6.mockResolvedValue(["2001:db8::1"]);

    expect(await checkEmailDomain(`ana@${domain()}`)).to.deep.equal({ deliverable: true, reason: "IMPLICIT_MX" });
    expect(resolve4).toHaveBeenCalledOnce();
    expect(resolve6).toHaveBeenCalledOnce();
  });

  it("no MX and no address record: not deliverable", async () => {
    resolveMx.mockResolvedValue([]);
    expect(await checkEmailDomain(`ana@${domain()}`)).to.deep.equal({ deliverable: false, reason: "NO_MAIL_SERVER" });
  });

  it("fails open on a DNS outage, and doesn't cache the failure", async () => {
    resolveMx.mockRejectedValueOnce(dnsError("ETIMEOUT")).mockResolvedValueOnce([{ exchange: "mx.example.net" }]);
    const address = `ana@${domain()}`;

    expect(await checkEmailDomain(address)).to.deep.equal({ deliverable: true, reason: "LOOKUP_FAILED" });
    expect(await checkEmailDomain(address)).to.deep.equal({ deliverable: true, reason: "MX" });
    expect(resolveMx).toHaveBeenCalledTimes(2);
  });

  it("fails open when the address-record fallback errors", async () => {
    resolveMx.mockRejectedValue(dnsError("ENODATA"));
    resolve4.mockRejectedValue(dnsError("ESERVFAIL"));
    expect(await checkEmailDomain(`ana@${domain()}`)).to.deep.equal({ deliverable: true, reason: "LOOKUP_FAILED" });
  });

  it("caches an answer for 10 minutes, then asks again (fake timers)", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-11-20T10:00:00Z") });
    resolveMx.mockResolvedValue([{ exchange: "mx.example.net" }]);
    const address = `ana@${domain()}`;

    await checkEmailDomain(address);
    vi.setSystemTime(new Date("2026-11-20T10:09:59Z"));
    await checkEmailDomain(address);
    expect(resolveMx).toHaveBeenCalledOnce();

    vi.setSystemTime(new Date("2026-11-20T10:10:01Z"));
    await checkEmailDomain(address);
    expect(resolveMx).toHaveBeenCalledTimes(2);
  });
});
