// Reads process.env once, so the rest of the app never touches it directly.
// Locally, `npm run dev` loads the root .env. In Docker, compose sets the variables.

function list(value, fallback) {
  return (value ?? fallback)
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 8000),
  corsOrigins: list(process.env.CORS_ORIGINS, "http://localhost:3000"),
};

module.exports = { env };
