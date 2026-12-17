import { getCommonsImage, searchCommonsImage } from "./commons";
import {
  getCountryIndex,
  getEnglishName,
  getMedia,
  getOccurrencePoints,
  getOccurrenceSummary,
  getSpeciesByKey,
  matchSpecies,
  probeGbif,
} from "./gbif";
import { getRequestCount, mapLimit, resetRequestCount } from "./http";
import { hasIucnToken, lookupIucn } from "./iucn";
import { seedSpecies } from "./seed";
import { taxonForClass } from "./taxonomy";
import type {
  Category,
  CategorySource,
  IucnStatus,
  OccurrencePoint,
  SpeciesSeed,
  SyncError,
  SyncOutcome,
  SyncedSpecies,
  Taxon,
} from "./types";
import { getStatusLabels, lookupWikidataBatch, toWikidataStatus, type WikidataLookup } from "./wikidata";

export interface SyncOptions {
  concurrency?: number;
  catalog?: SpeciesSeed[];
  pointLimit?: number;
  onProgress?: (done: number, total: number, speciesId: string) => void;
  iucnCache?: {
    get: (scientificName: string) => IucnStatus | null;
    set: (scientificName: string, status: IucnStatus) => Promise<void>;
  };
}

function pickRecordCategory(categories: Record<string, number>): Category | null {
  let best: { category: Category; count: number } | null = null;
  for (const category of ["CR", "EN", "VU", "EW", "NT"] as const) {
    const count = categories[category] ?? 0;
    if (count > (best?.count ?? 0)) best = { category, count };
  }
  return best?.category ?? null;
}

function normalizeDate(value: string | null): string | null {
  if (!value) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/**
 * GBIF vernaculars are noisy: they sometimes return all-caps codes such as
 * "AFPE", abbreviations, or echo the scientific name. Only accept
 * human-looking common names.
 */
function isUsableName(name: string | null | undefined, scientificName: string): boolean {
  if (!name) return false;
  const trimmed = name.trim();
  if (trimmed.length < 4) return false;
  if (trimmed.toLowerCase() === scientificName.toLowerCase()) return false;
  if (/^[A-Z0-9]{2,6}$/.test(trimmed)) return false;
  return true;
}

/** Curated name first, then GBIF vernacular, then the Wikidata English label. */
function chooseName(
  seed: SpeciesSeed,
  gbifName: string | null,
  wikidataLabel: string | null,
): string {
  for (const candidate of [seed.nameEn, gbifName, wikidataLabel]) {
    if (!isUsableName(candidate, seed.scientificName)) continue;
    const trimmed = candidate!.trim();
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  }
  return seed.scientificName;
}

/**
 * Pulls a live snapshot from open sources for every tracked species:
 * GBIF for taxonomy, occurrences, countries, points and media; the IUCN API
 * when a token is configured, otherwise Wikidata P141 for status. Wikimedia
 * Commons fills image gaps through Wikidata P18.
 */
export async function syncCatalog(options: SyncOptions = {}): Promise<SyncOutcome> {
  const catalog = options.catalog?.length ? options.catalog : seedSpecies;
  const startedAt = new Date().toISOString();
  const concurrency = options.concurrency ?? 4;
  const pointLimit = options.pointLimit ?? 40;
  const errors: SyncError[] = [];
  resetRequestCount();

  const countries = await getCountryIndex();

  if (!(await probeGbif())) {
    throw new Error("GBIF source is unreachable; keeping the previous published release");
  }

  // Pass 1 — Wikidata is batched: two requests per 50 species.
  let lookupByName = new Map<string, WikidataLookup>();
  try {
    lookupByName = await lookupWikidataBatch(
      catalog.map((seed) => seed.nameEn || seed.scientificName),
    );
  } catch (error) {
    errors.push({
      speciesId: "*",
      source: "wikidata",
      message: error instanceof Error ? error.message : String(error),
    });
  }
  const emptyLookup: WikidataLookup = {
    taxonQid: null,
    statusQid: null,
    updatedAt: null,
    imageFilename: null,
    label: null,
  };
  const lookupById = new Map(
    catalog.map((seed) => [
      seed.id,
      lookupByName.get(seed.nameEn || seed.scientificName) ?? emptyLookup,
    ]),
  );
  const statusQids = [...lookupById.values()]
    .map((entry) => entry.statusQid)
    .filter((qid): qid is string => Boolean(qid));
  let statusLabels = new Map<string, string>();
  try {
    statusLabels = await getStatusLabels(statusQids);
  } catch (error) {
    errors.push({
      speciesId: "*",
      source: "wikidata-labels",
      message: error instanceof Error ? error.message : String(error),
    });
  }

  // Pass 2 — GBIF per species.
  let done = 0;
  const species = await mapLimit(catalog, concurrency, async (seed): Promise<SyncedSpecies> => {
    const warnings: string[] = [];
    const lookup = lookupById.get(seed.id) ?? emptyLookup;
    let gbifKey: number | null = seed.gbifKey ?? null;
    let gbifStatus: string | null = null;
    let className: string | null = null;
    let orderName: string | null = null;
    let nameEn = chooseName(seed, null, lookup.label);
    let occurrenceCount = 0;
    let syncedCountries: SyncedSpecies["countries"] = [];
    let recordCategories: Record<string, number> = {};
    let points: OccurrencePoint[] = [];
    let lat = seed.lat;
    let lng = seed.lng;
    let asset: SyncedSpecies["asset"] = null;

    if (gbifKey) {
      try {
        const detail = await getSpeciesByKey(gbifKey);
        gbifStatus = detail.status;
        className = detail.className;
        orderName = detail.order;
      } catch (error) {
        errors.push({
          speciesId: seed.id,
          source: "gbif-species",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    } else {
      try {
        const match = await matchSpecies(seed.scientificName);
        gbifKey = match.acceptedUsageKey ?? match.usageKey;
        gbifStatus = match.status;
        className = match.className;
        orderName = match.order;
        if (!gbifKey) warnings.push("GBIF taxon match returned no key");
        if (match.confidence !== null && match.confidence < 90) {
          warnings.push(`GBIF match confidence ${match.confidence}%`);
        }
      } catch (error) {
        errors.push({
          speciesId: seed.id,
          source: "gbif-match",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    if (gbifKey) {
      try {
        const gbifName = await getEnglishName(gbifKey);
        nameEn = chooseName(seed, gbifName, lookup.label);
      } catch {
        warnings.push("GBIF vernacular name unavailable");
      }
      try {
        const summary = await getOccurrenceSummary(gbifKey, countries);
        occurrenceCount = summary.count;
        syncedCountries = summary.countries;
        recordCategories = summary.categories;
        if (summary.lat !== null && summary.lng !== null) {
          lat = summary.lat;
          lng = summary.lng;
        }
      } catch (error) {
        errors.push({
          speciesId: seed.id,
          source: "gbif-occurrence",
          message: error instanceof Error ? error.message : String(error),
        });
      }
      try {
        const offset =
          occurrenceCount > pointLimit
            ? Math.floor(
                Math.random() * Math.min(2000, Math.max(1, occurrenceCount - pointLimit)),
              )
            : 0;
        points = await getOccurrencePoints(gbifKey, pointLimit, offset);
      } catch {
        warnings.push("GBIF occurrence points unavailable");
      }
      try {
        asset = await getMedia(gbifKey);
      } catch {
        warnings.push("GBIF media unavailable");
      }
    }

    if (!points.length && Number.isFinite(lat) && Number.isFinite(lng)) {
      points = [{ lat, lng }];
    }

    let category: Category = seed.category;
    let categorySource: CategorySource = seed.fallbackSource ?? "curated";
    let categorySourceUrl: string | null = null;
    let categoryUpdatedAt: string | null = null;

    if (hasIucnToken()) {
      try {
        const cached = options.iucnCache?.get(seed.scientificName) ?? null;
        const iucn = cached ?? (await lookupIucn(seed.scientificName));
        if (iucn?.category) {
          category = iucn.category;
          categorySource = "iucn";
          categorySourceUrl = iucn.url;
          categoryUpdatedAt = normalizeDate(iucn.updatedAt);
          if (!cached && options.iucnCache) {
            try {
              await options.iucnCache.set(seed.scientificName, iucn);
            } catch {
              warnings.push("IUCN cache write failed");
            }
          }
        } else {
          warnings.push("IUCN API returned no usable assessment");
        }
      } catch (error) {
        errors.push({
          speciesId: seed.id,
          source: "iucn",
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }

    if (categorySource !== "iucn") {
      const status = toWikidataStatus(lookup, statusLabels);
      if (status.category) {
        category = status.category;
        categorySource = "wikidata";
        categorySourceUrl = status.url;
        categoryUpdatedAt = normalizeDate(status.updatedAt);
      } else {
        const recordCategory = pickRecordCategory(recordCategories);
        if (recordCategory) {
          category = recordCategory;
          categorySource = "gbif";
          categorySourceUrl = gbifKey ? `https://www.gbif.org/species/${gbifKey}` : null;
        } else if (seed.fallbackSource === "gbif") {
          categorySource = "gbif";
          categorySourceUrl = gbifKey ? `https://www.gbif.org/species/${gbifKey}` : null;
          warnings.push("No live conservation status; using GBIF discovery category");
        } else {
          warnings.push("No live conservation status; using curated category");
        }
      }
    }

    // Image fallbacks are independent of the status source, so they also run
    // when an IUCN assessment supplied the category.
    if (!asset && lookup.imageFilename) {
      try {
        asset = await getCommonsImage(lookup.imageFilename);
      } catch {
        warnings.push("Wikimedia Commons image unavailable");
      }
    }
    if (!asset) {
      try {
        asset = await searchCommonsImage(seed.scientificName, nameEn);
      } catch {
        warnings.push("Wikimedia Commons search unavailable");
      }
    }

    done += 1;
    options.onProgress?.(done, catalog.length, seed.id);

    return {
      seed,
      gbifKey,
      gbifStatus,
      scientificName: seed.scientificName,
      nameEn,
      nameZh: seed.nameZh,
      taxon: taxonForClass(className, orderName, seed.taxon),
      className,
      category,
      categorySource,
      categorySourceUrl,
      categoryUpdatedAt,
      occurrenceCount,
      countries: syncedCountries,
      points,
      lat,
      lng,
      asset,
      threats: seed.threats,
      trend: seed.trend || "Unknown",
      trendSource: "curated",
      warnings,
    };
  });

  return {
    species,
    errors,
    startedAt,
    finishedAt: new Date().toISOString(),
    requestCount: getRequestCount(),
  };
}
