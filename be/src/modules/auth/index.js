// Public API of the auth module. Other modules import from here, never from inner files.
const { authRouter } = require("./auth.routes");
const { toAdminUser, toPublicUser } = require("./auth.serializer");

module.exports = { authRouter, toPublicUser, toAdminUser };
