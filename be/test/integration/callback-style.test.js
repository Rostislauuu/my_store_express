// [TEST-5] Callback-style async code. Every other test awaits promises; these show the
// older style. Vitest has no done() callback (Mocha and Jest do), so a callback test
// wraps the callback in a Promise and awaits that: the test fails if the callback
// reports an error, and times out if it's never called.
const { Readable } = require("node:stream");

const { acceptImages } = require("../../src/middleware/multipart");
const { requireTrustedOrigin } = require("../../src/middleware/require-trusted-origin");
const { anonymous, ORIGIN } = require("../helpers/api");

/** Calls an Express middleware and resolves with whatever it passes to next(). */
const runMiddleware = (middleware, req) =>
  new Promise((resolve, reject) => {
    try {
      middleware(req, {}, (error) => resolve(error ?? null));
    } catch (error) {
      reject(error);
    }
  });

/** A request a middleware can read: headers plus a body stream. */
function fakeRequest({ method = "POST", headers = {}, body = "" }) {
  const req = Readable.from([Buffer.from(body)]);
  req.method = method;
  req.headers = Object.fromEntries(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  req.get = (name) => req.headers[name.toLowerCase()];
  return req;
}

describe("Callback-style async code [TEST-5]", () => {
  it("Supertest's .end(callback), node-style (error first)", async () => {
    const res = await new Promise((resolve, reject) => {
      anonymous()
        .get("/products")
        .end((error, response) => (error ? reject(error) : resolve(response)));
    });

    expect(res.status).to.equal(200);
    expect(res.body.items).to.be.an("array");
  });

  it("an Express middleware calls next() with no argument to continue", async () => {
    const req = fakeRequest({ headers: { Origin: ORIGIN } });
    expect(await runMiddleware(requireTrustedOrigin, req)).to.equal(null);
  });

  it("multer reports through a callback, which acceptImages turns into next(error)", async () => {
    const middleware = acceptImages({ field: "images", maxFiles: 2, maxBytes: 1024 });
    // A multipart body cut off before its closing boundary.
    const body = '--b\r\nContent-Disposition: form-data; name="data"\r\n\r\n{"name":"Lamp"';
    const req = fakeRequest({
      headers: { "Content-Type": "multipart/form-data; boundary=b", "Content-Length": String(body.length) },
      body,
    });

    const error = await runMiddleware(middleware, req);

    expect(error).to.include({ status: 400, code: "MALFORMED_BODY" });
  });

  it("a callback that's handed an error fails the promise", async () => {
    const failing = (callback) => setImmediate(() => callback(new Error("disk full")));
    await expect(new Promise((resolve, reject) => failing((error) => (error ? reject(error) : resolve())))).rejects.toThrow(
      "disk full",
    );
  });
});
