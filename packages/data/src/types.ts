export type Category =
  | "CR"
  | "EN"
  | "VU"
  | "NT"
  | "LC"
  | "DD"
  | "NE"
  | "EW"
  | "EX";

export type Taxon = "mammal" | "bird" | "reptile" | "amphibian" | "fish" | "other";

export type CategorySource = "iucn" | "wikidata" | "curated" | "gbif";

export const CATEGORY_WEIGHT: Record<string, number> = {
  CR: 3,
  EN: 2,
  VU: 1,
};

export const CATEGORY_LABEL: Record<Category, string> = {
  EX: "Extinct",
  EW: "Extinct in the Wild",
  CR: "Critically Endangered",
  EN: "Endangered",
  VU: "Vulnerable",
  NT: "Near Threatened",
  LC: "Least Concern",
  DD: "Data Deficient",
  NE: "Not Evaluated",
};

export const TAXON_LABEL: Record<Taxon, string> = {
  mammal: "Mammals",
  bird: "Birds",
  reptile: "Reptiles",
  amphibian: "Amphibians",
  fish: "Fishes",
  other: "Other animals",
};

export interface SpeciesSeed {
  id: string;
  scientificName: string;
  nameEn: string;
  nameZh: string;
  category: Category;
  taxon: Taxon;
  lat: number;
  lng: number;
  countryCode: string;
  countryName: string;
  countryNameEn: string;
  habitat: string;
  trend: string;
  threats: string[];
  gbifKey?: number | null;
  fallbackSource?: CategorySource;
  origin?: "curated" | "discovered";
}

export interface OccurrencePoint {
  lat: number;
  lng: number;
}

export interface CuratedAsset {
  image: string;
  credit: string;
  license: string;
  sourceUrl: string;
}

export interface SyncedCountry {
  code: string;
  name: string;
  occurrences: number;
}

export interface SyncedAsset {
  url: string;
  credit: string;
  license: string;
  sourceUrl: string;
  source: string;
}

export interface SyncedSpecies {
  seed: SpeciesSeed;
  gbifKey: number | null;
  gbifStatus: string | null;
  scientificName: string;
  nameEn: string;
  nameZh: string;
  taxon: Taxon;
  className: string | null;
  category: Category;
  categorySource: CategorySource;
  categorySourceUrl: string | null;
  categoryUpdatedAt: string | null;
  occurrenceCount: number;
  countries: SyncedCountry[];
  points: OccurrencePoint[];
  lat: number;
  lng: number;
  asset: SyncedAsset | null;
  threats: string[];
  trend: string;
  trendSource: CategorySource;
  warnings: string[];
}

export interface SyncError {
  speciesId: string;
  source: string;
  message: string;
}

export interface SyncOutcome {
  species: SyncedSpecies[];
  errors: SyncError[];
  startedAt: string;
  finishedAt: string;
  requestCount: number;
}

export interface GbifMatch {
  usageKey: number | null;
  acceptedUsageKey: number | null;
  scientificName: string | null;
  canonicalName: string | null;
  status: string | null;
  rank: string | null;
  confidence: number | null;
  className: string | null;
  order: string | null;
  family: string | null;
}

export interface GbifOccurrenceSummary {
  count: number;
  countries: SyncedCountry[];
  categories: Record<string, number>;
}

export interface GbifSpeciesDetail {
  key: number;
  scientificName: string | null;
  canonicalName: string | null;
  status: string | null;
  rank: string | null;
  className: string | null;
  order: string | null;
  family: string | null;
  kingdom: string | null;
}

export interface GbifMedia {
  url: string;
  credit: string;
  license: string;
  sourceUrl: string;
  source: string;
}

export interface WikidataStatus {
  qid: string | null;
  label: string | null;
  category: Category | null;
  updatedAt: string | null;
  url: string | null;
  imageFilename: string | null;
}

export interface IucnStatus {
  category: Category | null;
  updatedAt: string | null;
  url: string | null;
  assessmentId: string | null;
}
