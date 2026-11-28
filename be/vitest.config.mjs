// Vitest (TEST-*). Tests run against my_store_test on the Docker Postgres: a mock or
// SQLite would prove nothing about row locks. test/global-setup.mjs creates and migrates it.
//   npm test             every suite
//   npm run test:race    the PoC race suite only (CART-11)
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["test/**/*.test.js"],
    // describe, it, beforeEach and expect without imports: the test files are CommonJS,
    // and Vitest can't be require()d.
    globals: true,
    globalSetup: ["test/global-setup.mjs"],
    setupFiles: ["test/setup.js"],
    // A child process per file, so each one gets its own Sequelize pool and env.
    pool: "forks",
    // One shared database, truncated before each test, so files run one after another.
    fileParallelism: false,
    // The race suite waits on real row locks.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // npm run coverage (COV-1, 2, 5, 6, 7).
    coverage: {
      provider: "v8",
      // Every source file counts, even one no test loads (COV-10).
      include: ["src/**/*.js"],
      exclude: [
        // Wiring and config: run by every test, so they'd only inflate the numbers.
        "src/server.js",
        // The worker's entry point, like server.js: its parts (jobs/) are tested directly.
        "src/worker.js",
        "src/config/**",
        // OpenAPI JSDoc and Swagger UI, documentation rather than behaviour.
        "src/modules/docs/**",
      ],
      reporter: ["text-summary", "text", "html", "lcov"],
      reportsDirectory: "coverage",
      // The gate (COV-5): npm run coverage exits 1 below any of these.
      thresholds: { statements: 85, lines: 85, functions: 85, branches: 80 },
    },
  },
});
