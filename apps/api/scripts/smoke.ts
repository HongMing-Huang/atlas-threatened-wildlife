export {};

const base = process.env.API_URL ?? "http://127.0.0.1:8787";

async function json<T = any>(path: string): Promise<T> {
  const response = await fetch(`${base}${path}`);
  if (!response.ok) throw new Error(`${path} returned ${response.status}`);
  return (await response.json()) as T;
}

const health = await json("/api/health");
if (!health.ok || health.database !== "up") throw new Error("health check failed");
if (!health.release?.id) throw new Error("no published release");

const species = await json("/api/species?limit=500");
if (species.items.length < 50) {
  throw new Error(`expected at least 50 species in the published release, received ${species.items.length}`);
}

const meta = await json("/api/meta");
if (!meta.release?.id) throw new Error("meta has no release");
if (!meta.countries?.length) throw new Error("meta has no country distribution");
if (!meta.licenses?.length) throw new Error("meta has no image licenses");

const speciesBoard = await json("/api/leaderboard?board=species&limit=5");
if (!Array.isArray(speciesBoard.items) || speciesBoard.items.length === 0) {
  throw new Error("species leaderboard is empty");
}
const regionBoard = await json("/api/leaderboard?board=region&limit=5");
if (!Array.isArray(regionBoard.items) || regionBoard.items.length === 0) {
  throw new Error("region leaderboard is empty");
}
const taxonBoard = await json("/api/leaderboard?board=taxon&limit=5");
if (!Array.isArray(taxonBoard.items) || taxonBoard.items.length === 0) {
  throw new Error("taxon leaderboard is empty");
}

const detail = await json(`/api/species/${species.items[0].id}`);
if (!detail.item?.nameEn) throw new Error("species detail missing");

const comparison = await json("/api/comparison");
if (!["ok", "single_release"].includes(comparison.state)) {
  throw new Error(`unexpected comparison state ${comparison.state}`);
}

const points = await json("/api/points");
if (!Array.isArray(points.points) || points.points.length === 0) {
  throw new Error("global points endpoint is empty");
}

const contributions = await json("/api/contributions");
if (!Array.isArray(contributions.items)) throw new Error("contributions is not an array");

const sync = await json("/api/sync/status");
if (!sync.latest) throw new Error("no sync run recorded");

console.log(
  `smoke ok · release=${meta.release.id} · species=${species.items.length} · ` +
    `regions=${meta.countries.length} · topSpecies=${speciesBoard.items[0].nameEn} · ` +
    `comparison=${comparison.state} · lastSync=${sync.latest.status} · writers=${sync.writers}`,
);
