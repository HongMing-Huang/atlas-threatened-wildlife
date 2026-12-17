export {};

import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

const base = process.env.API_URL ?? "http://127.0.0.1:8787";
const output = process.argv[2];

if (!output) {
  throw new Error("usage: export-snapshot.ts <output.json>");
}

async function json<T = any>(path: string): Promise<T> {
  const response = await fetch(`${base}${path}`);
  if (!response.ok) {
    throw new Error(`${path} returned ${response.status}. Is the API running at ${base}?`);
  }
  return (await response.json()) as T;
}

const [health, meta, releases, catalog, species, regions, points, speciesBoard, regionBoard, taxonBoard, comparison, contributions] =
  await Promise.all([
    json("/api/health"),
    json("/api/meta"),
    json("/api/releases"),
    json("/api/catalog"),
    json("/api/species?limit=300"),
    json("/api/regions"),
    json("/api/points"),
    json("/api/leaderboard?board=species&limit=100"),
    json("/api/leaderboard?board=region&limit=100"),
    json("/api/leaderboard?board=taxon&limit=100"),
    json("/api/comparison?limit=100"),
    json("/api/contributions"),
  ]);

const details: Record<string, unknown> = {};
for (const item of species.items as Array<{ id: string }>) {
  const detail = await json(`/api/species/${item.id}`);
  details[item.id] = detail.item;
}

const snapshot = {
  generatedAt: new Date().toISOString(),
  health,
  meta,
  releases: releases.items,
  catalog: catalog.items,
  species: species.items,
  details,
  regions: regions.items,
  points,
  leaderboards: {
    species: speciesBoard,
    region: regionBoard,
    taxon: taxonBoard,
  },
  comparison,
  contributions: contributions.items,
  sync: {
    running: false,
    writers: false,
    latest: meta.sync?.latest
      ? { ...meta.sync.latest, status: "snapshot", error: null }
      : null,
  },
};

await mkdir(dirname(output), { recursive: true });
await writeFile(output, JSON.stringify(snapshot), "utf8");
console.log(
  `snapshot written · release=${meta.release?.id} · species=${species.items.length} · regions=${regions.items.length}`,
);
