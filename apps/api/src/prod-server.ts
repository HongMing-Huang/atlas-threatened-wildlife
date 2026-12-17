import "./embedded.js";
import "./env.js";
import { createHash } from "node:crypto";
import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { getRequestListener } from "@hono/node-server";
import { app, startSyncScheduler } from "./server.js";
import { handleSnapshotApi, type Snapshot } from "./snapshot-api.js";

const root = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(root, "public");
const snapshotPath = process.env.SNAPSHOT_PATH ?? path.join(root, "snapshot.json");

const snapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as Snapshot;

interface SpeciesImagePack {
  index: Record<string, { offset: number; length: number }>;
  blob: Buffer;
}

function loadSpeciesImagePack(): SpeciesImagePack | null {
  const packPath = path.join(root, "species-images.pack");
  if (!existsSync(packPath)) return null;
  const buffer = readFileSync(packPath);
  if (buffer.length < 12 || buffer.subarray(0, 8).toString("ascii") !== "ATLSPK01") return null;
  const indexLength = buffer.readUInt32LE(8);
  const index = JSON.parse(
    buffer.subarray(12, 12 + indexLength).toString("utf8"),
  ) as SpeciesImagePack["index"];
  return { index, blob: buffer.subarray(12 + indexLength) };
}

// Species photos ship as one binary pack so deployments stay under the
// platform's per-source image-file limit while remaining same-origin.
const speciesImages = loadSpeciesImagePack();

function serveSpeciesImage(
  request: http.IncomingMessage,
  response: http.ServerResponse,
  pathname: string,
): boolean {
  if (!speciesImages || !pathname.startsWith("/species-images/")) return false;
  let name: string;
  try {
    name = decodeURIComponent(pathname.slice("/species-images/".length));
  } catch {
    return false;
  }
  const entry = speciesImages.index[name];
  if (!entry) return false;
  const body = speciesImages.blob.subarray(entry.offset, entry.offset + entry.length);
  response.writeHead(200, {
    "Content-Type": "image/jpeg",
    "Content-Length": body.length,
    "Cache-Control": "public, max-age=604800",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(request.method === "HEAD" ? undefined : body);
  return true;
}

const mime: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".xml": "application/xml; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".geojson": "application/geo+json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

// Client-rendered routes. Everything else that is not a real file returns 404
// so crawlers do not index a soft-404 copy of the homepage.
const SPA_ROUTES = new Set([
  "/",
  "/rankings",
  "/changes",
  "/method",
  "/data",
  "/explorer",
  "/dashboard",
  "/explore",
  "/landing",
]);

const CACHE_LONG = "public, max-age=31536000, immutable";
const CACHE_HOURLY = "public, max-age=3600";
const CACHE_NONE = "no-cache";

function acceptsGzip(request: http.IncomingMessage): boolean {
  const header = request.headers["accept-encoding"];
  return typeof header === "string" && /\bgzip\b/.test(header);
}

const COMPRESSIBLE = new Set([".html", ".js", ".css", ".json", ".svg", ".geojson", ".txt", ".xml"]);

const gzipCache = new Map<string, Buffer>();

function sendJson(
  request: http.IncomingMessage,
  response: http.ServerResponse,
  status: number,
  payload: unknown,
): void {
  const body = Buffer.from(JSON.stringify(payload));
  const etag = `"${createHash("sha1").update(body).digest("base64url")}"`;
  const headers: http.OutgoingHttpHeaders = {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "public, max-age=60",
    ETag: etag,
    Vary: "Accept-Encoding",
  };
  if (request.headers["if-none-match"] === etag) {
    response.writeHead(304, headers);
    response.end();
    return;
  }
  let output: Buffer = body;
  if (acceptsGzip(request) && body.length >= 1024) {
    let compressed = gzipCache.get(etag);
    if (!compressed) {
      compressed = gzipSync(body);
      if (gzipCache.size > 256) gzipCache.clear();
      gzipCache.set(etag, compressed);
    }
    output = compressed;
    headers["Content-Encoding"] = "gzip";
  }
  headers["Content-Length"] = output.length;
  response.writeHead(status, headers);
  response.end(output);
}

const staticGzipCache = new Map<string, { size: number; mtimeMs: number; body: Buffer }>();

/** Compresses text assets once per file version and caches the bytes. */
function compressedFile(filePath: string): Buffer | null {
  if (!COMPRESSIBLE.has(path.extname(filePath).toLowerCase())) return null;
  const stats = statSync(filePath);
  if (stats.size < 1024) return null;
  const cached = staticGzipCache.get(filePath);
  if (cached && cached.size === stats.size && cached.mtimeMs === stats.mtimeMs) {
    return cached.body;
  }
  const body = gzipSync(readFileSync(filePath), { level: 6 });
  if (staticGzipCache.size > 64) staticGzipCache.clear();
  staticGzipCache.set(filePath, { size: stats.size, mtimeMs: stats.mtimeMs, body });
  return body;
}

function sendFile(
  request: http.IncomingMessage,
  response: http.ServerResponse,
  filePath: string,
  cacheControl: string,
  status = 200,
): void {
  const ext = path.extname(filePath).toLowerCase();
  const type = mime[ext] ?? "application/octet-stream";
  const compressed = acceptsGzip(request) ? compressedFile(filePath) : null;
  if (compressed) {
    const headers: http.OutgoingHttpHeaders = {
      "Content-Type": type,
      "Content-Length": compressed.length,
      "Content-Encoding": "gzip",
      "Cache-Control": cacheControl,
      "X-Content-Type-Options": "nosniff",
      Vary: "Accept-Encoding",
    };
    if (status !== 200) headers["X-Robots-Tag"] = "noindex";
    response.writeHead(status, headers);
    response.end(request.method === "HEAD" ? undefined : compressed);
    return;
  }

  const size = statSync(filePath).size;
  const headers: http.OutgoingHttpHeaders = {
    "Content-Type": type,
    "Content-Length": size,
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff",
    Vary: "Accept-Encoding",
  };
  if (status !== 200) headers["X-Robots-Tag"] = "noindex";
  response.writeHead(status, headers);
  if (request.method === "HEAD") {
    response.end();
    return;
  }
  createReadStream(filePath).pipe(response);
}

function sendNotFound(request: http.IncomingMessage, response: http.ServerResponse): void {
  const page = path.join(publicDir, "404.html");
  if (existsSync(page) && statSync(page).isFile()) {
    sendFile(request, response, page, CACHE_NONE, 404);
    return;
  }
  const body = "<!doctype html><meta charset=\"utf-8\"><title>Page not found</title><p>Page not found. <a href=\"/\">Open Atlas</a>.</p>";
  response.writeHead(404, {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": CACHE_NONE,
    "X-Robots-Tag": "noindex",
  });
  response.end(request.method === "HEAD" ? undefined : body);
}

function serveStatic(request: http.IncomingMessage, response: http.ServerResponse, url: URL): void {
  let pathname: string;
  try {
    pathname = decodeURIComponent(url.pathname);
  } catch {
    response.writeHead(400);
    response.end("Bad request");
    return;
  }

  const relative = pathname.replace(/^\/+/, "");
  const resolved = path.resolve(publicDir, relative);
  if (resolved !== publicDir && !resolved.startsWith(publicDir + path.sep)) {
    response.writeHead(403);
    response.end("Forbidden");
    return;
  }

  // Generated pages live at /species/<id>/index.html and /sources/index.html.
  // Redirect the slash-less form once so canonical URLs stay unambiguous.
  const directoryIndex = path.join(resolved, "index.html");
  if (existsSync(directoryIndex) && statSync(directoryIndex).isFile()) {
    if (!pathname.endsWith("/")) {
      response.writeHead(301, { Location: `${pathname}/${url.search}` });
      response.end();
      return;
    }
    sendFile(request, response, directoryIndex, CACHE_NONE);
    return;
  }

  if (existsSync(resolved) && statSync(resolved).isFile()) {
    const cache = pathname.startsWith("/assets/")
      ? CACHE_LONG
      : pathname.startsWith("/species-images/")
        ? "public, max-age=604800"
        : pathname === "/sitemap.xml" || pathname === "/robots.txt" || pathname === "/llms.txt"
          ? CACHE_HOURLY
          : CACHE_NONE;
    sendFile(request, response, resolved, cache);
    return;
  }

  const normalizedPath =
    pathname.length > 1 && pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  if (path.extname(pathname) || !SPA_ROUTES.has(normalizedPath)) {
    sendNotFound(request, response);
    return;
  }

  sendFile(request, response, path.join(publicDir, "index.html"), CACHE_NONE);
}

// DATABASE_URL switches the deployment from the read-only snapshot to the full
// PostgreSQL API (writes, sync, SSE) while this file keeps serving the static build.
const liveApi = process.env.DATABASE_URL ? getRequestListener(app.fetch) : null;

const server = http.createServer((request, response) => {
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`);

  if (liveApi && url.pathname.startsWith("/api/")) {
    void liveApi(request, response);
    return;
  }

  // The snapshot deployment keeps the live-sync stream open so the SPA can
  // report "snapshot" instead of repeatedly reconnecting and logging 404s.
  if (url.pathname === "/api/events") {
    if (request.method !== "GET") {
      response.writeHead(405, { Allow: "GET" });
      response.end();
      return;
    }
    response.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    });
    response.write("retry: 30000\n");
    response.write("event: hello\ndata: {}\n\n");
    const keepAlive = setInterval(() => {
      if (!response.writableEnded) response.write(": ping\n\n");
    }, 30_000);
    request.on("close", () => clearInterval(keepAlive));
    return;
  }

  if (serveSpeciesImage(request, response, url.pathname)) return;

  const api = handleSnapshotApi(
    snapshot,
    url.pathname,
    url.searchParams,
    request.method ?? "GET",
  );
  if (api) {
    sendJson(request, response, api.status, api.body);
    return;
  }
  serveStatic(request, response, url);
});

const port = Number(process.env.PORT ?? 8000);
server.listen(port, "0.0.0.0", () => {
  console.log(
    `Atlas server on http://0.0.0.0:${port} · mode=${liveApi ? "postgres" : "snapshot"} · release=${snapshot.meta?.release?.id ?? "unknown"}`,
  );
  // With a database attached the hosted process also ingests on a schedule; the
  // advisory lock stops replicas from running the same tick twice.
  if (liveApi) startSyncScheduler();
});

process.on("SIGTERM", () => server.close());
process.on("SIGINT", () => server.close());
