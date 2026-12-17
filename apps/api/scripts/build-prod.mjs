import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const scriptDir = path.join(apiRoot, "scripts");
const repoRoot = path.resolve(apiRoot, "../..");
const webDist = path.join(repoRoot, "apps/web/dist");
const publicDir = path.join(apiRoot, "src/public");
const snapshotPath = path.join(apiRoot, "src/snapshot.json");
// Deployment builds reuse the snapshot that was exported from the live
// database; only a full local build re-exports it from the running API.
const skipSnapshot = process.argv.includes("--no-snapshot");

function run(command, args, cwd) {
  console.log(`\n$ ${command} ${args.join(" ")}`);
  execFileSync(command, args, { cwd, stdio: "inherit" });
}

run("pnpm", ["--filter", "@atlas/web", "build"], repoRoot);

if (!existsSync(webDist)) throw new Error(`web build output missing: ${webDist}`);
rmSync(publicDir, { recursive: true, force: true });
mkdirSync(publicDir, { recursive: true });
cpSync(webDist, publicDir, { recursive: true });
console.log(`copied web build → ${publicDir}`);

// Static, citable species pages plus robots/sitemap/llms.txt. Runs after the
// SPA build so it can overwrite nothing and ship alongside the hashed assets.
run(process.execPath, [path.join(scriptDir, "build-seo.mjs")], apiRoot);
console.log(`generated SEO pages → ${publicDir}`);

if (!skipSnapshot) {
  run(path.join(apiRoot, "node_modules/.bin/tsx"), ["scripts/export-snapshot.ts", snapshotPath], apiRoot);
  // Bring every remote species image into the deployment so the UI never
  // depends on slow or hotlink-blocking third-party hosts.
  run(process.execPath, [path.join(scriptDir, "localize-images.mjs"), snapshotPath], apiRoot);
}

// Bundle the read-only server to plain JavaScript so production runs on Node
// without tsx, and ship its static files next to it. esbuild is used instead of
// `tsc` because part of the API source still uses extensionless ESM imports,
// which tsc cannot emit for NodeNext; the bundle is what the Dockerfile runs.
const distDir = path.join(apiRoot, "dist");
rmSync(distDir, { recursive: true, force: true });
run(
  process.execPath,
  [path.join(scriptDir, "bundle-prod.mjs"), "--outfile", path.join(distDir, "prod-server.js")],
  apiRoot,
);
cpSync(publicDir, path.join(distDir, "public"), { recursive: true });
const imagePack = path.join(apiRoot, "image-cache", "species-images.pack");
if (existsSync(imagePack)) {
  cpSync(imagePack, path.join(distDir, "species-images.pack"));
}
cpSync(snapshotPath, path.join(distDir, "snapshot.json"));

const snapshotSize = statSync(snapshotPath).size;
console.log(
  `\nproduction bundle ready · public=${publicDir} · snapshot=${(snapshotSize / 1024).toFixed(1)} KB · server=${distDir}`,
);
console.log("start with: pnpm --filter @atlas/api start:prod");
