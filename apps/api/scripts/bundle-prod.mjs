import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outIndex = process.argv.indexOf("--outfile");
const outfile =
  outIndex > -1 && process.argv[outIndex + 1]
    ? path.resolve(apiRoot, process.argv[outIndex + 1])
    : path.join(apiRoot, "dist-server", "server.mjs");
mkdirSync(path.dirname(outfile), { recursive: true });

await build({
  entryPoints: [path.join(apiRoot, "src/prod-server.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  outfile,
  // `pg` is CommonJS and calls require() for node built-ins; give the ESM bundle
  // a real require so those calls resolve instead of throwing.
  banner: {
    js: 'import { createRequire as __atlasCreateRequire } from "node:module"; const require = __atlasCreateRequire(import.meta.url);',
  },
  logLevel: "info",
});

console.log(`self-contained server → ${outfile}`);
