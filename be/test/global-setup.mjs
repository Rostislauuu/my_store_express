// Runs once, in Vitest's main process, before any test file: creates my_store_test if
// it's missing, then runs the migrations on it.
import { execSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const BE_DIR = path.resolve(import.meta.dirname, "..");

export async function setup() {
  // The root .env supplies the database credentials. Variables already set win.
  try {
    process.loadEnvFile(path.resolve(BE_DIR, "../.env"));
  } catch {
    // No .env: rely on the environment.
  }
  process.env.NODE_ENV = "test";

  const { Client } = require("pg");
  const { env } = require("../src/config/env");
  const database = `${env.db.name}_test`;

  const client = new Client({
    host: env.db.host,
    port: env.db.port,
    user: env.db.user,
    password: env.db.password,
    database: "postgres",
  });
  try {
    await client.connect();
  } catch (error) {
    throw new Error(`Postgres isn't reachable (${error.message}). Start it with \`docker compose up -d\`.`);
  }
  const { rowCount } = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [database]);
  if (rowCount === 0) await client.query(`CREATE DATABASE "${database}"`);
  await client.end();

  execSync("npx sequelize-cli db:migrate", { cwd: BE_DIR, env: process.env, stdio: "pipe" });
}
