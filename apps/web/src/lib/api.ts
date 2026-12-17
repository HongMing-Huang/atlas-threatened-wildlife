export type Category = "EX" | "EW" | "CR" | "EN" | "VU" | "NT" | "LC" | "DD" | "NE";

export interface CountryCount {
  code: string;
  name: string;
  occurrences: number;
}

export interface SpeciesItem {
  id: string;
  nameEn: string;
  nameZh: string;
  scientificName: string;
  taxon: string;
  category: Category;
  categoryLabel: string;
  categorySource: "iucn" | "wikidata" | "curated" | "gbif";
  categorySourceUrl: string | null;
  categoryUpdatedAt: string | null;
  occurrenceCount: number;
  countryCount: number;
  trend: string | null;
  dataStatus: string;
  gbifKey: number | null;
  lat: number;
  lng: number;
  image: string | null;
  imageCredit: string | null;
  imageLicense: string | null;
  imageSourceUrl: string | null;
  countries: CountryCount[];
}

export interface ThreatItem {
  label: string;
  position: number;
  code: string | null;
  severity: string | null;
  scope: string | null;
  source: string;
}

export interface ChangeItem {
  kind: string;
  reason: string;
  old_category: string | null;
  new_category: string | null;
  old_occurrence: number | null;
  new_occurrence: number | null;
  species_id: string;
  name_en: string;
  name_zh: string;
  scientific_name: string;
  taxon: string;
  image_url: string | null;
  evidence_source: string | null;
  evidence_url: string | null;
  excerpt: string | null;
  created_at?: string;
}

export interface SpeciesDetail extends SpeciesItem {
  habitat: string | null;
  threats: ThreatItem[];
  previous: {
    category: string;
    occurrenceCount: number;
    occurrenceDelta: number;
  } | null;
  changes: Array<{
    kind: string;
    reason: string;
    old_category: string | null;
    new_category: string | null;
    created_at: string;
    evidence_source: string | null;
    evidence_url: string | null;
    excerpt: string | null;
  }>;
}

export interface Release {
  id: string;
  label: string;
  source: string;
  status: "draft" | "published" | "withdrawn";
  speciesCount: number;
  requestCount: number;
  startedAt: string | null;
  publishedAt: string;
  withdrawnAt: string | null;
  notes: string | null;
  changes?: number;
}

export interface SyncRun {
  id: number;
  status: string;
  trigger: string;
  releaseId: string | null;
  startedAt: string;
  finishedAt: string | null;
  durationMs: number | null;
  speciesOk: number;
  speciesFailed: number;
  requestCount: number;
  error: string | null;
}

export interface SyncState {
  running: boolean;
  intervalMinutes: number;
  latest: SyncRun | null;
  writers: boolean;
}

export interface Meta {
  release: Release | null;
  total: number;
  tracked: number;
  categories: Record<string, number>;
  taxons: Record<string, number>;
  taxonLabels: Record<string, string>;
  countries: Array<{ code: string; name: string; count: number }>;
  licenses: Array<{ license: string; count: number }>;
  sources: Record<string, number>;
  official?: {
    gbif: string;
    wikidata: string;
    commons: string;
    iucn: string;
  };
  sync: SyncState;
  writers: boolean;
}

export interface RegionItem {
  code: string;
  name: string;
  nameZh: string | null;
  speciesCount: number;
  score: number;
  categories: { CR: number; EN: number; VU: number };
  occurrences: number;
  topSpecies: Array<{
    id: string;
    nameEn: string;
    category: string;
    occurrenceCount: number;
  }>;
}

export interface SpeciesBoardItem extends SpeciesItem {
  rank: number;
  threatCount: number;
  previousOccurrenceCount: number | null;
  occurrenceDelta: number | null;
  previousCategory: string | null;
}

export interface RegionBoardItem {
  rank: number;
  code: string;
  name: string;
  speciesCount: number;
  score: number;
  categories: { CR: number; EN: number; VU: number };
  occurrences: number;
}

export interface TaxonBoardItem {
  rank: number;
  taxon: string;
  label: string;
  speciesCount: number;
  categories: { CR: number; EN: number; VU: number };
  occurrences: number;
}

export interface PointSpecies {
  id: string;
  nameEn: string;
  category: string;
}

export interface CatalogItem {
  id: string;
  gbif_key: string | null;
  scientific_name: string;
  name_en: string | null;
  name_zh: string | null;
  category_hint: string;
  taxon: string;
  origin: "curated" | "discovered";
  added_at: string;
}

export interface PointsResponse {
  release: Release | null;
  species: PointSpecies[];
  points: Array<[number, number, number]>;
}

export interface LeaderboardResponse {  board: "region" | "species" | "taxon";
  release: Release | null;
  previousRelease: Release | null;
  total: number;
  items: Array<RegionBoardItem | SpeciesBoardItem | TaxonBoardItem>;
}

export interface ComparisonResponse {
  state: "ok" | "single_release" | "no_release";
  from: Release | null;
  to: Release | null;
  totals?: {
    from: { species: number; occurrences: number };
    to: { species: number; occurrences: number };
  };
  counts?: {
    from: Record<string, number>;
    to: Record<string, number>;
  };
  groups: Array<{ kind: string; reason: string; count: number }>;
  total: number;
  items: ChangeItem[];
}

export interface Contribution {
  id: number;
  species_id: string | null;
  species_name: string | null;
  field: string;
  current_value: string | null;
  proposed_value: string;
  note: string | null;
  source_url: string | null;
  status: "pending" | "approved" | "rejected";
  reviewer: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export type ContributionField =
  | "habitat"
  | "image"
  | "threat"
  | "name"
  | "description"
  | "distribution";

export interface ContributionInput {
  speciesId: string;
  field: ContributionField;
  proposedValue: string;
  currentValue?: string;
  note?: string;
  sourceUrl: string;
}

class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal, headers: { Accept: "application/json" } });
  if (!response.ok) {
    throw new ApiError(response.status, `${path} returned ${response.status}`);
  }
  return (await response.json()) as T;
}

function params(values: Record<string, string | number | undefined | null>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : "";
}

export const api = {
  meta: (signal?: AbortSignal) => get<Meta>("/api/meta", signal),

  species: (
    filters: {
      q?: string;
      level?: string;
      taxon?: string;
      country?: string;
      release?: string;
      limit?: number;
      offset?: number;
    },
    signal?: AbortSignal,
  ) =>
    get<{ release: Release | null; total: number; items: SpeciesItem[] }>(
      `/api/species${params({ ...filters, limit: filters.limit ?? 200, compact: 1 })}`,
      signal,
    ),

  catalog: (
    filters: { origin?: string; q?: string } = {},
    signal?: AbortSignal,
  ) => get<{ total: number; items: CatalogItem[] }>(`/api/catalog${params(filters)}`, signal),

  speciesDetail: (id: string, signal?: AbortSignal) =>
    get<{ release: Release | null; previousRelease: Release | null; item: SpeciesDetail }>(
      `/api/species/${encodeURIComponent(id)}`,
      signal,
    ),

  regions: (
    filters: { level?: string; taxon?: string; release?: string } = {},
    signal?: AbortSignal,
  ) =>
    get<{ release: Release | null; items: RegionItem[] }>(
      `/api/regions${params(filters)}`,
      signal,
    ),

  points: (
    filters: { level?: string; taxon?: string; country?: string; release?: string } = {},
    signal?: AbortSignal,
  ) => get<PointsResponse>(`/api/points${params(filters)}`, signal),

  leaderboard: (
    filters: {
      board: "region" | "species" | "taxon";
      level?: string;
      taxon?: string;
      q?: string;
      release?: string;
      limit?: number;
      offset?: number;
    },
    signal?: AbortSignal,
  ) =>
    get<LeaderboardResponse>(
      `/api/leaderboard${params({ ...filters, limit: filters.limit ?? 30 })}`,
      signal,
    ),

  comparison: (
    filters: { from?: string; to?: string; level?: string; reason?: string; limit?: number } = {},
    signal?: AbortSignal,
  ) => get<ComparisonResponse>(`/api/comparison${params({ ...filters, limit: filters.limit ?? 100 })}`, signal),

  releases: (signal?: AbortSignal) => get<{ items: Release[] }>("/api/releases", signal),

  contributions: (signal?: AbortSignal) => get<{ items: Contribution[] }>("/api/contributions", signal),

  submitContribution: async (input: ContributionInput, token: string) => {
    const response = await fetch("/api/contributions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(input),
    });
    const payload = (await response.json().catch(() => null)) as
      | { item?: Contribution; error?: string }
      | null;
    if (!response.ok) {
      const message =
        payload && typeof payload.error === "string"
          ? payload.error
          : `/api/contributions returned ${response.status}`;
      throw new ApiError(response.status, message);
    }
    return payload as { item: Contribution };
  },

  syncStatus: (signal?: AbortSignal) => get<SyncState>("/api/sync/status", signal),
};
