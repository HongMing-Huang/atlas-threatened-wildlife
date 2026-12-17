import { COUNTRY_ENUM } from "./countries";
import { fetchJson } from "./http";
import type {
  GbifMatch,
  GbifMedia,
  GbifOccurrenceSummary,
  GbifSpeciesDetail,
  OccurrencePoint,
  SyncedCountry,
} from "./types";

const GBIF = "https://api.gbif.org/v1";

export interface CountryIndex {
  byIso2: Map<string, { iso3: string; name: string }>;
  byIso3: Map<string, string>;
}

interface CountryEnumRow {
  iso2: string;
  iso3: string;
  title: string;
}

interface FacetResponse {
  count: number;
  facets?: Array<{ field: string; counts: Array<{ name: string; count: number }> }>;
}

let countryCache: CountryIndex | null = null;

export async function getCountryIndex(): Promise<CountryIndex> {
  if (countryCache) return countryCache;
  const byIso2 = new Map<string, { iso3: string; name: string }>();
  const byIso3 = new Map<string, string>();
  for (const [iso2, iso3, name] of COUNTRY_ENUM) {
    byIso2.set(iso2.toUpperCase(), { iso3, name });
    byIso3.set(iso3.toUpperCase(), name);
  }
  countryCache = { byIso2, byIso3 };
  return countryCache;
}

/** Cheap reachability probe so an outage fails fast instead of looping. */
export async function probeGbif(): Promise<boolean> {
  try {
    await fetchJson(`${GBIF}/species/2435238`, { retries: 1, timeoutMs: 8000 });
    return true;
  } catch {
    return false;
  }
}

export async function matchSpecies(name: string): Promise<GbifMatch> {
  const data = await fetchJson<Record<string, unknown>>(
    `${GBIF}/species/match?name=${encodeURIComponent(name)}`,
  );
  const key = typeof data.usageKey === "number" ? data.usageKey : null;
  const accepted = typeof data.acceptedUsageKey === "number" ? data.acceptedUsageKey : null;
  return {
    usageKey: key,
    acceptedUsageKey: accepted,
    scientificName: typeof data.scientificName === "string" ? data.scientificName : null,
    canonicalName: typeof data.canonicalName === "string" ? data.canonicalName : null,
    status: typeof data.status === "string" ? data.status : null,
    rank: typeof data.rank === "string" ? data.rank : null,
    confidence: typeof data.confidence === "number" ? data.confidence : null,
    className: (data.class as string | undefined) ?? null,
    order: (data.order as string | undefined) ?? null,
    family: (data.family as string | undefined) ?? null,
  };
}

export async function getEnglishName(key: number): Promise<string | null> {
  const data = await fetchJson<{ results?: Array<{ vernacularName?: string; language?: string }> }>(
    `${GBIF}/species/${key}/vernacularNames?language=eng&limit=8`,
  );
  const hit = (data.results ?? []).find((row) => row.language === "eng" && row.vernacularName);
  return hit?.vernacularName?.trim() || null;
}

export async function getSpeciesByKey(key: number): Promise<GbifSpeciesDetail> {
  const data = await fetchJson<Record<string, unknown>>(`${GBIF}/species/${key}`);
  return {
    key,
    scientificName: typeof data.scientificName === "string" ? data.scientificName : null,
    canonicalName: typeof data.canonicalName === "string" ? data.canonicalName : null,
    status: typeof data.taxonomicStatus === "string" ? data.taxonomicStatus : null,
    rank: typeof data.rank === "string" ? data.rank : null,
    className: typeof data.class === "string" ? data.class : null,
    order: typeof data.order === "string" ? data.order : null,
    family: typeof data.family === "string" ? data.family : null,
    kingdom: typeof data.kingdom === "string" ? data.kingdom : null,
  };
}

/**
 * Discovers species that actually have threatened-species occurrence records in
 * a taxonomic class. Used to grow the tracked catalog beyond the curated seed.
 */
export async function discoverSpeciesKeys(
  category: string,
  classKey: number,
  limit: number,
): Promise<Array<{ key: number; count: number }>> {
  const data = await fetchJson<FacetResponse>(
    `${GBIF}/occurrence/search?iucnRedListCategory=${category}` +
      `&kingdomKey=1&classKey=${classKey}&limit=0&facet=speciesKey&facetLimit=${limit}`,
  );
  const facet = (data.facets ?? []).find((entry) => entry.field === "SPECIES_KEY") ?? data.facets?.[0];
  return (facet?.counts ?? [])
    .map((entry) => ({ key: Number(entry.name), count: entry.count }))
    .filter((entry) => Number.isFinite(entry.key));
}

export async function getOccurrenceSummary(
  key: number,
  countries: CountryIndex,
): Promise<GbifOccurrenceSummary & { lat: number | null; lng: number | null }> {
  const facetUrl =
    `${GBIF}/occurrence/search?speciesKey=${key}&occurrenceStatus=PRESENT` +
    `&limit=0&facet=country&facet=iucnRedListCategory&facetLimit=80`;
  const facetData = await fetchJson<FacetResponse>(facetUrl);
  const countryFacet = (facetData.facets ?? []).find((facet) => facet.field === "COUNTRY");
  const categoryFacet = (facetData.facets ?? []).find(
    (facet) => facet.field === "IUCN_RED_LIST_CATEGORY",
  );
  const categories: Record<string, number> = {};
  for (const row of categoryFacet?.counts ?? []) {
    if (row.name) categories[row.name] = row.count;
  }
  const mapped: SyncedCountry[] = [];
  for (const row of countryFacet?.counts ?? []) {
    const iso2 = row.name?.toUpperCase();
    const match = iso2 ? countries.byIso2.get(iso2) : undefined;
    if (!match) continue;
    mapped.push({ code: match.iso3, name: match.name, occurrences: row.count });
  }
  mapped.sort((a, b) => b.occurrences - a.occurrences);

  const pointUrl =
    `${GBIF}/occurrence/search?speciesKey=${key}&occurrenceStatus=PRESENT` +
    `&hasCoordinate=true&hasGeospatialIssue=false&limit=1`;
  let lat: number | null = null;
  let lng: number | null = null;
  try {
    const point = await fetchJson<{ results?: Array<Record<string, unknown>> }>(pointUrl);
    const row = point.results?.[0];
    if (row && typeof row.decimalLatitude === "number" && typeof row.decimalLongitude === "number") {
      lat = row.decimalLatitude;
      lng = row.decimalLongitude;
    }
  } catch {
    // Coordinates are optional; the species still appears in lists.
  }

  return { count: facetData.count ?? 0, countries: mapped, categories, lat, lng };
}

/**
 * Samples georeferenced occurrence points for the globe. The cap keeps the
 * global dot field readable and the release payload bounded.
 */
export async function getOccurrencePoints(
  key: number,
  limit = 40,
  offset = 0,
): Promise<OccurrencePoint[]> {
  const data = await fetchJson<{
    results?: Array<{ decimalLatitude?: number; decimalLongitude?: number }>;
  }>(
    `${GBIF}/occurrence/search?speciesKey=${key}&occurrenceStatus=PRESENT` +
      `&hasCoordinate=true&hasGeospatialIssue=false&limit=${Math.min(limit, 100)}&offset=${Math.max(0, offset)}`,
  );
  const seen = new Set<string>();
  const points: OccurrencePoint[] = [];
  for (const row of data.results ?? []) {
    const lat = row.decimalLatitude;
    const lng = row.decimalLongitude;
    if (typeof lat !== "number" || typeof lng !== "number") continue;
    const dedupe = `${lat.toFixed(2)}:${lng.toFixed(2)}`;
    if (seen.has(dedupe)) continue;
    seen.add(dedupe);
    points.push({ lat, lng });
  }
  return points;
}

const LICENSE_RANK: Array<[RegExp, number]> = [
  [/^https?:\/\/creativecommons\.org\/publicdomain\/zero/i, 0],
  [/^https?:\/\/creativecommons\.org\/licenses\/by\/4\.0/i, 1],
  [/^https?:\/\/creativecommons\.org\/licenses\/by\/3\.0/i, 2],
  [/^https?:\/\/creativecommons\.org\/licenses\/by\/2\.5/i, 3],
  [/^https?:\/\/creativecommons\.org\/licenses\/by-sa/i, 4],
  [/^https?:\/\/creativecommons\.org\/licenses\/by-nc\/4\.0/i, 5],
  [/^https?:\/\/creativecommons\.org\/licenses\/by-nc/i, 6],
];

function licenseRank(license: string): number {
  for (const [pattern, rank] of LICENSE_RANK) if (pattern.test(license)) return rank;
  return 99;
}

function shortLicense(license: string): string {
  if (/publicdomain\/zero/i.test(license)) return "CC0 1.0";
  const bySa = license.match(/licenses\/(by-sa)\/([\d.]+)/i);
  if (bySa) return `CC ${bySa[1].toUpperCase()} ${bySa[2]}`;
  const byNc = license.match(/licenses\/(by-nc(?:-sa|-nd)?)\/([\d.]+)/i);
  if (byNc) return `CC ${byNc[1].toUpperCase()} ${byNc[2]}`;
  const by = license.match(/licenses\/(by)\/([\d.]+)/i);
  if (by) return `CC BY ${by[2]}`;
  return license;
}

function publisherRank(publisher: string | undefined): number {
  if (!publisher) return 2;
  if (/inaturalist/i.test(publisher)) return 0;
  if (/wikimedia/i.test(publisher)) return 1;
  return 2;
}

interface MediaResult {
  key?: number;
  references?: string;
  media?: Array<{
    identifier?: string;
    license?: string;
    creator?: string | string[];
    publisher?: string;
    references?: string;
    title?: string;
  }>;
}

/**
 * Picks the most reusable still image available for a taxon through GBIF.
 * Licenses are ranked so CC0/CC BY beat NC variants; unknown licenses are skipped.
 */
export async function getMedia(key: number): Promise<GbifMedia | null> {
  const data = await fetchJson<{ results?: MediaResult[] }>(
    `${GBIF}/occurrence/search?speciesKey=${key}&mediaType=StillImage&limit=30`,
  );
  const candidates: Array<{ media: NonNullable<MediaResult["media"]>[number]; occurrence?: MediaResult }> = [];
  for (const result of data.results ?? []) {
    for (const media of result.media ?? []) {
      if (media.identifier && media.license) candidates.push({ media, occurrence: result });
    }
  }
  candidates.sort(
    (a, b) =>
      publisherRank(a.media.publisher) - publisherRank(b.media.publisher) ||
      licenseRank(a.media.license ?? "") - licenseRank(b.media.license ?? ""),
  );
  const best = candidates.find((candidate) => licenseRank(candidate.media.license ?? "") < 99);
  if (!best) return null;

  const creator = Array.isArray(best.media.creator)
    ? best.media.creator.join(", ")
    : best.media.creator;
  const publisher = best.media.publisher ?? "GBIF";
  return {
    url: best.media.identifier as string,
    credit: creator ? `${creator} / ${publisher}` : publisher,
    license: shortLicense(best.media.license as string),
    sourceUrl:
      best.media.references ??
      best.occurrence?.references ??
      (best.occurrence?.key ? `https://www.gbif.org/occurrence/${best.occurrence.key}` : "https://www.gbif.org"),
    source: "GBIF occurrence media",
  };
}
