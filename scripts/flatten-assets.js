const fs = require("node:fs");
const path = require("node:path");

// Pages uploads everything in its output directory. Keep OpenNext's server
// modules outside it and let Wrangler bundle them through this entry point.
const root = path.resolve(".open-next");
const assets = path.join(root, "assets");
for (const file of ["worker.js", "assets/_routes.json", "assets/_headers"]) {
  fs.accessSync(path.join(root, file), fs.constants.R_OK);
}
fs.writeFileSync(
  path.join(assets, "_worker.js"),
  'export { default } from "../worker.js";\nexport * from "../worker.js";\n',
);
