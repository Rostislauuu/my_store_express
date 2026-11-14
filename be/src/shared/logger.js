// One place for log output, so a structured logger (pino) can replace it later.
const write = (stream, level) => (message, meta) => {
  const line = `${new Date().toISOString()} ${level} ${message}`;
  if (meta === undefined) stream(line);
  else stream(line, meta);
};

const logger = {
  info: write(console.log, "info"),
  warn: write(console.warn, "warn"),
  error: write(console.error, "error"),
};

module.exports = { logger };
