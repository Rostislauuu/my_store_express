// Supertest against createApp(), signed in as a given user. Requests carry a trusted
// Origin, as fe's do, so the CSRF origin check passes.
const { randomUUID } = require("node:crypto");

const request = require("supertest");

const { createApp } = require("../../src/app");
const { authConfig } = require("../../src/config/auth");
const { env } = require("../../src/config/env");
const { signAccessToken } = require("../../src/shared/auth/access-token");

const app = createApp();
const ORIGIN = env.corsOrigins[0];
const ACCESS = authConfig.cookies.access.name;
const REFRESH = authConfig.cookies.refresh.name;

function client(cookie) {
  const send = (method) => (path) => {
    const req = request(app)[method](`/api/v1${path}`).set("Origin", ORIGIN);
    return cookie ? req.set("Cookie", cookie) : req;
  };
  return { get: send("get"), post: send("post"), put: send("put"), patch: send("patch"), delete: send("delete") };
}

/** Requests as this user. requireAuth checks the JWT and token_version, not the session. */
function as(user, sessionId = randomUUID()) {
  const token = signAccessToken(user, sessionId);
  return client(`${ACCESS}=${token}`);
}

const anonymous = () => client(null);

/**
 * The cookies a response set, by name: { value, attributes } with attribute names in
 * lowercase ("httponly", "samesite", "path", "max-age"). A cleared cookie has value "".
 */
function cookiesOf(res) {
  const cookies = {};
  for (const header of res.headers["set-cookie"] ?? []) {
    const [pair, ...parts] = header.split(";").map((part) => part.trim());
    const [name, ...value] = pair.split("=");
    const attributes = {};
    for (const part of parts) {
      const [key, ...rest] = part.split("=");
      attributes[key.toLowerCase()] = rest.length > 0 ? rest.join("=") : true;
    }
    cookies[name] = { value: decodeURIComponent(value.join("=")), attributes };
  }
  return cookies;
}

/**
 * A browser's cookie jar, reduced to what these tests need: it starts from a sign-in
 * response and takes every later Set-Cookie, so a refresh rotates what it sends.
 */
function session(res) {
  const jar = {};
  const take = (response) => {
    for (const [name, { value }] of Object.entries(cookiesOf(response))) {
      if (value) jar[name] = value;
      else delete jar[name];
    }
    return response;
  };
  take(res);
  const header = () =>
    Object.entries(jar)
      .map(([name, value]) => `${name}=${value}`)
      .join("; ");

  const api = {};
  for (const method of ["get", "post", "put", "patch", "delete"]) {
    // superagent emits "response" before the awaited request resolves, so the jar is
    // current by the time the test reads it.
    api[method] = (path) => client(header())[method](path).on("response", take);
  }
  return { api, jar, access: () => jar[ACCESS], refresh: () => jar[REFRESH] };
}

/** Requests that carry exactly this Cookie header. */
const withCookies = (cookie) => client(cookie);

module.exports = { app, ORIGIN, ACCESS, REFRESH, as, anonymous, cookiesOf, session, withCookies };
