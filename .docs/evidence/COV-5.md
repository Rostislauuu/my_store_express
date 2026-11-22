# COV-5: minimum coverage thresholds, and the gate failing

**Card item:** configure minimum coverage thresholds.

## The configuration

In `be/vitest.config.mjs`:

```js
coverage: {
  provider: "v8",
  include: ["src/**/*.js"],
  exclude: ["src/server.js", "src/config/**", "src/modules/docs/**"],
  reporter: ["text-summary", "text", "html", "lcov"],
  thresholds: { statements: 85, lines: 85, functions: 85, branches: 80 },
},
```

`npm run coverage` exits with code 1 when any total is below its threshold, so a CI step or a pre-push hook that runs it fails.

**Why these numbers:**
- **85 and 80 are the guide's plan** (section 10.6), set before any baseline existed.
- **They sit well below today's totals** (98 / 91 / 99 / 99), so the race tests' small run-to-run changes ([COV-3](COV-3.md)) can't fail a run at random. The gate stops a real drop, such as a new module merged without tests.
- **Branches are lower** because defensive fallbacks (`??`, `||`) are often not worth a test ([COV-4](COV-4.md), row 8).

## The gate passing (2026-11-20)

```text
$ npm run coverage
 Test Files  15 passed (15)
      Tests  224 passed (224)
Statements   : 98.05% ( 1616/1648 )
Branches     : 90.67% ( 574/633 )
Functions    : 99.42% ( 348/350 )
Lines        : 98.92% ( 1467/1483 )
exit code 0
```

## The gate failing when it should (2026-11-20)

These are the unit tests alone, as if the integration suites had been deleted or skipped:

```text
$ npm run coverage -- test/unit
 Test Files  4 passed (4)
      Tests  32 passed (32)
Statements   : 12.37% ( 204/1648 )
Branches     : 9.47% ( 60/633 )
Functions    : 10.85% ( 38/350 )
Lines        : 12.4% ( 184/1483 )
ERROR: Coverage for lines (12.4%) does not meet global threshold (85%)
ERROR: Coverage for functions (10.85%) does not meet global threshold (85%)
ERROR: Coverage for statements (12.37%) does not meet global threshold (85%)
ERROR: Coverage for branches (9.47%) does not meet global threshold (80%)
exit code 1
```

Every test passed, and the run still failed. That's what the gate is for: passing tests that cover too little of the code.

Without `coverage.include` the same run reports 87.6% statements and **passes the gate**, because files no test loads simply disappear from the total. That's why `include` is part of the gate, not a detail ([COV-10](COV-10.md)).
