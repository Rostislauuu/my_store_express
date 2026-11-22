// Writes be/openapi.json from the route JSDoc, without starting the server or touching
// the database. fe generates its API types from that file, so commit it with route changes.
//   npm run openapi:export -w be
const fs = require("node:fs");
const path = require("node:path");

const { buildOpenApiSpec } = require("../src/modules/docs");

const target = path.join(__dirname, "..", "openapi.json");
const spec = buildOpenApiSpec();

fs.writeFileSync(target, `${JSON.stringify(spec, null, 2)}\n`);
console.log(`Wrote ${path.relative(process.cwd(), target)}: ${Object.keys(spec.paths).length} paths`);
