import { TAXON_LABEL } from "./snapshot-labels.js";

interface SnapshotCountry {
  code: string;
  name: string;
  occurrences: number;
}

interface SnapshotSpecies {
  id: string;
  nameEn: string;
  nameZh: string;
  scientificName: string;
  taxon: string;
  category: string;
  categoryLabel?: string;
  categorySource: string;
  categorySourceUrl: string | null;
  occurrenceCount: number;
  countryCount: number;
  trend: string | null;
  dataStatus: string;
  lat: number;
  lng: number;
  image: string | null;
  imageCredit: string | null;
  imageLicense: string | null;
  imageSourceUrl: string | null;
  countries: SnapshotCountry[];
}

export interface Snapshot {
  generatedAt: string;
  health: Record<string, unknown>;
  meta: Record<string, any>;
  releases: Array<Record<string, unknown>>;
  catalog: Array<Record<string, any>>;
  species: SnapshotSpecies[];
  details: Record<string, any>;
  regions: Array<Record<string, any>>;
  points: {
    release: Record<string, unknown> | null;
    species: Array<{ id: string; nameEn: string; category: string }>;
    points: Array<[number, number, number]>;
  };
  leaderboards: Record<string, any>;
  comparison: Record<string, any>;
  contributions: Array<Record<string, unknown>>;
  sync: Record<string, any>;
}

const WEIGHT: Record<string, number> = { CR: 3, EN: 2, VU: 1 };
const ORDER: Record<string, number> = {
  CR: 0,
  EN: 1,
  VU: 2,
  EW: 3,
  NT: 4,
  DD: 5,
  LC: 6,
  NE: 7,
  EX: 8,
};

function text(value: string | null, max = 200): string {
  return (value ?? "").trim().slice(0, max);
}

function int(value: string | null, fallback: number, min: number, max: number): number {
  if (value === null || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}

function filterSpecies(snapshot: Snapshot, params: URLSearchParams): SnapshotSpecies[] {
  const q = text(params.get("q"), 120).toLowerCase();
  const category = (text(params.get("category"), 4) || text(params.get("level"), 4)).toUpperCase();
  const taxon = text(params.get("taxon"), 20).toLowerCase();
  const country = text(params.get("country"), 3).toUpperCase();
  return snapshot.species.filter((item) => {
    if (category && item.category !== category) return false;
    if (taxon && item.taxon !== taxon) return false;
    if (country && !item.countries.some((entry) => entry.code === country)) return false;
    if (!q) return true;
    return [item.nameEn, item.nameZh, item.scientificName].some((value) =>
      value.toLowerCase().includes(q),
    );
  });
}

function sortByRisk(a: SnapshotSpecies, b: SnapshotSpecies): number {
  return (
    (ORDER[a.category] ?? 7) - (ORDER[b.category] ?? 7) ||
    b.occurrenceCount - a.occurrenceCount ||
    a.nameEn.localeCompare(b.nameEn)
  );
}

function isThreatened(category: string, level: string): boolean {
  return level ? category === level : ["CR", "EN", "VU"].includes(category);
}

function regionBoard(snapshot: Snapshot, level: string, taxon: string) {
  const map = new Map<string, any>();
  for (const species of snapshot.species) {
    if (!isThreatened(species.category, level)) continue;
    if (taxon && species.taxon !== taxon) continue;
    for (const country of species.countries) {
      const current = map.get(country.code) ?? {
        code: country.code,
        name: country.name,
        speciesCount: 0,
        score: 0,
        categories: { CR: 0, EN: 0, VU: 0 },
        occurrences: 0,
      };
      current.speciesCount += 1;
      current.score += WEIGHT[species.category] ?? 0;
      if (species.category in current.categories) current.categories[species.category] += 1;
      current.occurrences += country.occurrences;
      map.set(country.code, current);
    }
  }
  return [...map.values()].sort(
    (a, b) => b.score - a.score || b.speciesCount - a.speciesCount || a.name.localeCompare(b.name),
  );
}

function taxonBoard(snapshot: Snapshot, level: string) {
  const map = new Map<string, any>();
  for (const species of snapshot.species) {
    if (!isThreatened(species.category, level)) continue;
    const current = map.get(species.taxon) ?? {
      taxon: species.taxon,
      label: TAXON_LABEL[species.taxon] ?? species.taxon,
      speciesCount: 0,
      categories: { CR: 0, EN: 0, VU: 0 },
      occurrences: 0,
    };
    current.speciesCount += 1;
    if (species.category in current.categories) current.categories[species.category] += 1;
    current.occurrences += species.occurrenceCount;
    map.set(species.taxon, current);
  }
  return [...map.values()].sort(
    (a, b) => b.categories.CR - a.categories.CR || b.categories.EN - a.categories.EN || b.speciesCount - a.speciesCount,
  );
}

function jsonResponse(status: number, body: unknown): { status: number; body: unknown } {
  return { status, body };
}

/**
 * Read-only API over a frozen snapshot. Keeps the hosted demo on the same URL
 * contract as the live API without exposing a database or write path.
 */
export function handleSnapshotApi(
  snapshot: Snapshot,
  pathname: string,
  params: URLSearchParams,
  method: string,
): { status: number; body: unknown } | null {
  if (!pathname.startsWith("/api/")) return null;
  if (method !== "GET" && method !== "HEAD") {
    return jsonResponse(503, { error: "This deployment is a read-only data snapshot" });
  }

  if (pathname === "/api/health") {
    return jsonResponse(200, {
      ok: true,
      database: "snapshot",
      species: snapshot.species.length,
      release: snapshot.meta?.release ?? null,
      sync: snapshot.sync?.latest ?? null,
      writers: "disabled",
      time: new Date().toISOString(),
    });
  }
  if (pathname === "/api/meta") {
    return jsonResponse(200, { ...snapshot.meta, sync: snapshot.sync, writers: false });
  }
  if (pathname === "/api/releases") return jsonResponse(200, { items: snapshot.releases });
  if (pathname.startsWith("/api/releases/")) {
    const id = decodeURIComponent(pathname.slice("/api/releases/".length));
    const item = snapshot.releases.find((release) => release.id === id);
    return item ? jsonResponse(200, { item }) : jsonResponse(404, { error: "release not found" });
  }
  if (pathname === "/api/catalog") {
    const origin = text(params.get("origin"), 12).toLowerCase();
    const q = text(params.get("q"), 120).toLowerCase();
    const items = snapshot.catalog.filter((item) => {
      if (origin && item.origin !== origin) return false;
      if (!q) return true;
      return [item.scientific_name, item.name_en, item.name_zh]
        .filter(Boolean)
        .some((value: string) => value.toLowerCase().includes(q));
    });
    return jsonResponse(200, { total: items.length, items });
  }
  if (pathname === "/api/species") {
    const filtered = filterSpecies(snapshot, params).sort(sortByRisk);
    const limit = int(params.get("limit"), 60, 1, 500);
    const offset = int(params.get("offset"), 0, 0, 100_000);
    // List endpoints can omit per-species country breakdowns (the list UI only
    // shows a country count); detail requests still return the full record.
    const compact = params.get("compact") === "1";
    const items = filtered.slice(offset, offset + limit).map((item) => {
      if (!compact) return item;
      const summary: Record<string, unknown> = { ...item };
      delete summary.countries;
      return summary;
    });
    return jsonResponse(200, {
      release: snapshot.meta?.release ?? null,
      total: filtered.length,
      items,
    });
  }
  if (pathname.startsWith("/api/species/")) {
    const id = decodeURIComponent(pathname.slice("/api/species/".length));
    const item = snapshot.details[id];
    return item
      ? jsonResponse(200, { release: snapshot.meta?.release ?? null, item })
      : jsonResponse(404, { error: "species not found" });
  }
  if (pathname === "/api/regions") {
    const items = regionBoard(
      snapshot,
      text(params.get("level"), 4).toUpperCase(),
      text(params.get("taxon"), 20).toLowerCase(),
    );
    return jsonResponse(200, { release: snapshot.meta?.release ?? null, items });
  }
  if (pathname === "/api/points") {
    const level = text(params.get("level"), 4).toUpperCase();
    const taxon = text(params.get("taxon"), 20).toLowerCase();
    const country = text(params.get("country"), 3).toUpperCase();
    if (!level && !taxon && !country) return jsonResponse(200, snapshot.points);
    const allowed = new Set(
      snapshot.points.species
        .filter((entry) => {
          const species = snapshot.species.find((item) => item.id === entry.id);
          if (!species) return false;
          if (level && species.category !== level) return false;
          if (taxon && species.taxon !== taxon) return false;
          if (country && !species.countries.some((item) => item.code === country)) return false;
          return true;
        })
        .map((entry) => entry.id),
    );
    const species = snapshot.points.species.filter((entry) => allowed.has(entry.id));
    const remap = new Map(species.map((entry, index) => [entry.id, index]));
    const points = snapshot.points.points
      .filter(([, , index]) => allowed.has(snapshot.points.species[index]?.id ?? ""))
      .map(([lat, lng, index]) => [
        lat,
        lng,
        remap.get(snapshot.points.species[index].id) ?? 0,
      ]);
    return jsonResponse(200, {
      release: snapshot.points.release,
      species,
      points,
    });
  }
  if (pathname === "/api/leaderboard") {
    const board = text(params.get("board"), 12) || "region";
    const level = text(params.get("level"), 4).toUpperCase();
    const taxon = text(params.get("taxon"), 20).toLowerCase();
    const limit = int(params.get("limit"), 20, 1, 100);
    const offset = int(params.get("offset"), 0, 0, 10_000);

    if (board === "region") {
      const items = regionBoard(snapshot, level, taxon).map((item, index) => ({
        rank: index + 1,
        ...item,
      }));
      return jsonResponse(200, {
        board,
        release: snapshot.meta?.release ?? null,
        total: items.length,
        items: items.slice(offset, offset + limit),
      });
    }
    if (board === "taxon") {
      const items = taxonBoard(snapshot, level).map((item, index) => ({ rank: index + 1, ...item }));
      return jsonResponse(200, {
        board,
        release: snapshot.meta?.release ?? null,
        total: items.length,
        items: items.slice(offset, offset + limit),
      });
    }
    const filtered = snapshot.species
      .filter(
        (item) =>
          isThreatened(item.category, level) && (!taxon || item.taxon === taxon),
      )
      .sort(sortByRisk);
    const items = filtered.slice(offset, offset + limit).map((item, index) => {
      const detail = snapshot.details[item.id];
      return {
        rank: offset + index + 1,
        ...item,
        threatCount: Array.isArray(detail?.threats) ? detail.threats.length : 0,
        previousOccurrenceCount: detail?.previous?.occurrenceCount ?? null,
        occurrenceDelta:
          detail?.previous?.occurrenceCount == null
            ? null
            : item.occurrenceCount - detail.previous.occurrenceCount,
        previousCategory: detail?.previous?.category ?? null,
      };
    });
    return jsonResponse(200, {
      board: "species",
      release: snapshot.meta?.release ?? null,
      total: filtered.length,
      items,
    });
  }
  if (pathname === "/api/comparison") {
    const comparison = snapshot.comparison ?? { state: "no_release", items: [] };
    const level = text(params.get("level"), 4).toUpperCase();
    const reason = text(params.get("reason"), 40);
    const limit = int(params.get("limit"), 20, 1, 100);
    const offset = int(params.get("offset"), 0, 0, 10_000);
    const items = (comparison.items ?? []).filter(
      (item: any) =>
        (!level || item.old_category === level || item.new_category === level) &&
        (!reason || item.reason === reason),
    );
    return jsonResponse(200, {
      ...comparison,
      total: items.length,
      items: items.slice(offset, offset + limit),
    });
  }
  if (pathname === "/api/contributions") {
    const status = text(params.get("status"), 12);
    const items = snapshot.contributions.filter((item) => !status || item.status === status);
    return jsonResponse(200, { items });
  }
  if (pathname === "/api/sync/status") {
    return jsonResponse(200, { ...snapshot.sync, running: false, writers: false });
  }
  if (pathname === "/api/stats") {
    return jsonResponse(200, {
      release: snapshot.meta?.release ?? null,
      categories: snapshot.meta?.categories ?? {},
      assets: snapshot.species.filter((item) => item.image).length,
    });
  }
  return jsonResponse(404, { error: "not found" });
}
