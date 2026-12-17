import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Downloads every remote species image in the snapshot, resizes it to a small
 * local JPEG, and rewrites the snapshot to same-origin paths. Deployments then
 * serve images from the app itself instead of third-party hosts that may be
 * slow, rate-limit or block hotlinks.
 */
const apiRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const snapshotPath = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.join(apiRoot, "src/snapshot.json");
const cacheDir = path.join(apiRoot, "image-cache");
mkdirSync(cacheDir, { recursive: true });

function sourceUrl(url) {
  try {
    const parsed = new URL(url);
    if (/inaturalist/i.test(parsed.hostname) && /\/original\.(jpe?g|png)$/i.test(parsed.pathname)) {
      parsed.pathname = parsed.pathname.replace(/\/original\.(jpe?g|png)$/i, "/small.$1");
      parsed.search = "";
      return parsed.toString();
    }
    if (/^thumb\.wikimedia\.org$/i.test(parsed.hostname)) {
      parsed.hostname = "upload.wikimedia.org";
    }
    if (/upload\.wikimedia\.org$/i.test(parsed.hostname) && parsed.pathname.includes("/thumb/")) {
      parsed.pathname = parsed.pathname.replace(/\/(\d+)px-/, "/960px-");
      parsed.search = "";
      return parsed.toString();
    }
    if (/upload\.wikimedia\.org$/i.test(parsed.hostname)) {
      const match = parsed.pathname.match(/^(\/wikipedia\/[^/]+)\/([0-9a-f])\/([0-9a-f]{2})\/(.+)$/i);
      if (match) {
        parsed.pathname = `${match[1]}/thumb/${match[2]}/${match[3]}/${match[4]}/960px-${match[4]}`;
        parsed.search = "";
        return parsed.toString();
      }
    }
    return url;
  } catch {
    return url;
  }
}

async function fetchImage(url) {
  let lastError;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), attempt === 0 ? 15_000 : 25_000);
    try {
      const response = await fetch(url, {
        signal: controller.signal,
        headers: { "User-Agent": "AtlasImageCache/1.0" },
      });
      const type = response.headers.get("content-type") ?? "";
      if (!response.ok || !type.startsWith("image/")) {
        throw new Error(`HTTP ${response.status} ${type}`);
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      if (buffer.length < 512) throw new Error("image too small");
      return buffer;
    } catch (error) {
      lastError = error;
      await new Promise((resolve) => setTimeout(resolve, 800 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError;
}

function writeResized(buffer, target) {
  const temporary = `${target}.source`;
  writeFileSync(temporary, buffer);
  try {
    execFileSync(
      "sips",
      ["-Z", "320", "-s", "format", "jpeg", "-s", "formatOptions", "70", temporary, "--out", target],
      { stdio: "ignore" },
    );
    if (existsSync(target) && statSync(target).size > 512) {
      rmSync(temporary, { force: true });
      return true;
    }
  } catch {
    // fall through to the original bytes
  }
  rmSync(temporary, { force: true });
  return false;
}

const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8"));
const urls = new Set();
(function collect(value, key) {
  if (typeof value === "string") {
    const imageField = key === "image" || key === "image_url";
    if (
      /^https?:\/\//.test(value) &&
      (imageField || /\.(jpe?g|png|webp)(\?|$)/i.test(value))
    ) {
      urls.add(value);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) collect(entry, key);
    return;
  }
  if (value && typeof value === "object") {
    for (const [entryKey, entry] of Object.entries(value)) collect(entry, entryKey);
  }
})(snapshot, null);

const pending = [...urls];
const mapping = new Map();
const failures = [];
let cursor = 0;
let downloaded = 0;

async function worker() {
  while (cursor < pending.length) {
    const url = pending[cursor];
    cursor += 1;
    const hash = createHash("sha1").update(url).digest("hex").slice(0, 16);
    const target = path.join(cacheDir, `${hash}.jpg`);
    if (existsSync(target) && statSync(target).size > 512) {
      mapping.set(url, `/species-images/${hash}.jpg`);
      continue;
    }
    try {
      const buffer = await fetchImage(sourceUrl(url));
      if (!writeResized(buffer, target)) throw new Error("resize failed");
      mapping.set(url, `/species-images/${hash}.jpg`);
      downloaded += 1;
    } catch (error) {
      failures.push({ url, error: error instanceof Error ? error.message : String(error) });
    }
  }
}

await Promise.all(Array.from({ length: 6 }, worker));

function rewrite(value) {
  if (typeof value === "string") return mapping.get(value) ?? value;
  if (Array.isArray(value)) return value.map(rewrite);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, rewrite(entry)]));
  }
  return value;
}

writeFileSync(snapshotPath, JSON.stringify(rewrite(snapshot)));
const bytes = [...mapping.values()].reduce((sum, relative) => {
  const file = path.join(cacheDir, path.basename(relative));
  return sum + (existsSync(file) ? statSync(file).size : 0);
}, 0);

// Deployment platforms cap the number of image files per source, so bundle
// the cached JPEGs into one binary pack that the server serves by name.
const packIndex = {};
const chunks = [];
let offset = 0;
for (const name of readdirSync(cacheDir).filter((entry) => entry.endsWith(".jpg"))) {
  const body = readFileSync(path.join(cacheDir, name));
  packIndex[name] = { offset, length: body.length };
  chunks.push(body);
  offset += body.length;
}
const indexBuffer = Buffer.from(JSON.stringify(packIndex));
const header = Buffer.alloc(12);
header.write("ATLSPK01", 0, "ascii");
header.writeUInt32LE(indexBuffer.length, 8);
writeFileSync(
  path.join(cacheDir, "species-images.pack"),
  Buffer.concat([header, indexBuffer, ...chunks]),
);

console.log(
  `images localized · remote=${pending.length} · local=${mapping.size} · downloaded=${downloaded} · failed=${failures.length} · ${(bytes / 1024 / 1024).toFixed(1)} MB · pack=${((offset + indexBuffer.length + 12) / 1024 / 1024).toFixed(1)} MB`,
);
for (const failure of failures.slice(0, 12)) {
  console.log(`  ! ${failure.error} · ${failure.url.slice(0, 110)}`);
}
