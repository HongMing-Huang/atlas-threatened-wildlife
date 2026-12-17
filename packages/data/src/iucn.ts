import { fetchJson, wait } from "./http";
import type { Category, IucnStatus } from "./types";

const IUCN = "https://api.iucnredlist.org/api/v4";

const CATEGORY_CODES = new Set(["CR", "EN", "VU", "NT", "LC", "DD", "NE", "EW", "EX"]);

// The Red List API is occasionally slow from some networks. Keep a small
// global pause between calls and a short timeout so one species cannot stall
// the whole sync; failures fall back to Wikidata P141.
let lastIucnCall = 0;

async function throttleIucn(): Promise<void> {
  const interval = Number(process.env.IUCN_MIN_INTERVAL_MS ?? 250);
  if (!Number.isFinite(interval) || interval <= 0) return;
  const now = Date.now();
  const waitMs = Math.max(0, lastIucnCall + interval - now);
  lastIucnCall = now + waitMs;
  if (waitMs > 0) await wait(waitMs);
}

interface IucnAssessment {
  assessment_id?: number | string;
  sis_taxon_id?: number | string;
  red_list_category_code?: string;
  year_published?: number | string;
  latest?: boolean;
  assessment_date?: string;
  url?: string;
  scopes?: Array<{ code?: string | number }>;
}

interface IucnResponse {
  assessments?: IucnAssessment[];
}

export function hasIucnToken(): boolean {
  return Boolean(process.env.IUCN_API_TOKEN?.trim());
}

function splitName(scientificName: string): { genus: string; species: string } {
  const [genus, species] = scientificName.trim().split(/\s+/);
  return { genus: genus ?? "", species: species ?? "" };
}

/**
 * Optional authoritative adapter. The IUCN Red List API requires a bearer
 * token; without one the sync falls back to Wikidata P141. The response shape
 * is handled defensively because the API is versioned and only exercised
 * once a token is configured.
 */
export async function lookupIucn(scientificName: string): Promise<IucnStatus | null> {
  const token = process.env.IUCN_API_TOKEN?.trim();
  if (!token) return null;
  const { genus, species } = splitName(scientificName);
  if (!genus || !species) return null;

  const url =
    `${IUCN}/taxa/scientific_name?genus_name=${encodeURIComponent(genus)}` +
    `&species_name=${encodeURIComponent(species)}`;
  await throttleIucn();
  const data = await fetchJson<IucnResponse>(url, {
    headers: { Authorization: `Bearer ${token}` },
    timeoutMs: Number(process.env.IUCN_TIMEOUT_MS ?? 4000),
    retries: Number(process.env.IUCN_RETRIES ?? 0),
  });
  const assessments = data.assessments ?? [];
  if (!assessments.length) return null;

  // A species can have global and regional assessments; prefer the latest
  // global one so the category matches the worldwide Red List entry.
  const globalAssessments = assessments.filter(
    (item) => item.latest && item.scopes?.some((scope) => String(scope.code) === "1"),
  );
  const latest =
    globalAssessments[0] ??
    assessments.find((item) => item.latest) ??
    [...assessments].sort(
      (a, b) => Number(b.year_published ?? 0) - Number(a.year_published ?? 0),
    )[0];
  const code = (latest.red_list_category_code ?? "").toUpperCase();
  if (!code || !CATEGORY_CODES.has(code)) return null;

  const taxonId = latest.sis_taxon_id;
  return {
    category: code as Category,
    updatedAt: latest.assessment_date ?? (latest.year_published ? String(latest.year_published) : null),
    url:
      latest.url ??
      (taxonId
        ? `https://www.iucnredlist.org/species/${taxonId}/${latest.assessment_id ?? ""}`
        : "https://www.iucnredlist.org"),
    assessmentId: latest.assessment_id ? String(latest.assessment_id) : null,
  };
}
