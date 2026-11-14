// Auth responses carry user data and set cookies, so no cache may keep them.
function noStore(_req, res, next) {
  res.set("Cache-Control", "no-store");
  next();
}

module.exports = { noStore };
