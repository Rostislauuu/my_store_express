const { createApp } = require("./app");
const { env } = require("./config/env");

const server = createApp().listen(env.port, () => {
  console.log(`be listening on http://localhost:${env.port} (${env.nodeEnv})`);
});

// Docker sends SIGTERM on stop. Finish in-flight requests, then exit.
function shutdown(signal) {
  console.log(`${signal} received, closing server`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
