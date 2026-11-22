const { AppError } = require("../shared/app-error");

// CSRF layer: a state-changing request with a body must be application/json.
// An HTML form on another site can only send urlencoded, multipart or text/plain
// bodies without asking the browser first. A JSON body forces a CORS preflight,
// which our origin allowlist refuses. Requests without a body (POST /auth/refresh,
// /auth/logout) are unaffected.
//
// M8: provider webhooks are mounted before this in create-app.js.
//
// The one exception: picture uploads (ITEMS_DFA) send multipart/form-data, which a form on
// another site could also send. Only the exact method and path below may, and they keep the
// other two layers: the browser doesn't send SameSite=Strict cookies cross-site, and
// requireTrustedOrigin refuses a foreign Origin. AUTH_DFA records the exception.
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const MULTIPART_ROUTES = new Set(["POST /api/v1/staff/products"]);

const allowsMultipart = (req) =>
  MULTIPART_ROUTES.has(`${req.method} ${req.path}`) && Boolean(req.is("multipart/form-data"));

// Browsers and fetch send "Content-Length: 0" on a POST without data, which
// req.is() would count as a body, so the length is checked here directly.
const hasBody = (req) =>
  req.get("transfer-encoding") !== undefined || Number(req.get("content-length") ?? 0) > 0;

function requireJsonBody(req, _res, next) {
  if (!SAFE_METHODS.has(req.method) && hasBody(req) && !req.is("application/json") && !allowsMultipart(req)) {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Send the request body as application/json.");
  }
  next();
}

module.exports = { requireJsonBody };
