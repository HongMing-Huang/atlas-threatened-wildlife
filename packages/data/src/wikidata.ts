import { fetchJson } from "./http";
import type { Category, WikidataStatus } from "./types";

const WIKIPEDIA = "https://en.wikipedia.org/w/api.php";
const WIKIDATA = "https://www.wikidata.org/w/api.php";

interface WikipediaResponse {
  query?: {
    pages?: Record<
      string,
      { title?: string; pageprops?: { wikibase_item?: string } }
    >;
  };
}

interface WikidataClaimsResponse {
  entities?: Record<
    string,
    { claims?: Record<string, WikibaseClaim[]>; labels?: Record<string, { value?: string }> }
  >;
}

interface WikibaseClaim {
  rank?: string;
  mainsnak?: { datavalue?: { value?: unknown } };
  qualifiers?: Record<string, Array<{ datavalue?: { value?: { time?: string } } }>>;
}

interface WikidataLabelsResponse {
  entities?: Record<string, { labels?: Record<string, { value?: string }> }>;
}

const CATEGORY_BY_LABEL: Record<string, Category> = {
  "critically endangered": "CR",
  "endangered": "EN",
  "vulnerable": "VU",
  "near threatened": "NT",
  "least concern": "LC",
  "data deficient": "DD",
  "not evaluated": "NE",
  "extinct in the wild": "EW",
  "extinct": "EX",
};

function categoryFromLabel(label: string | null): Category | null {
  if (!label) return null;
  const normalized = label.trim().toLowerCase();
  return CATEGORY_BY_LABEL[normalized] ?? null;
}

function qidFromSnak(claim: WikibaseClaim): string | null {
  const value = claim.mainsnak?.datavalue?.value;
  if (value && typeof value === "object" && "id" in value && typeof value.id === "string") {
    return value.id;
  }
  return null;
}

export interface WikidataLookup {
  taxonQid: string | null;
  statusQid: string | null;
  updatedAt: string | null;
  imageFilename: string | null;
  label: string | null;
}

/**
 * Resolves a species' English Wikipedia page to its Wikidata item and reads
 * the IUCN conservation status (P141). Wikipedia redirects are followed, so
 * common names are enough — no hard-coded QIDs.
 */
export async function lookupWikidata(nameEn: string): Promise<WikidataLookup> {
  const empty: WikidataLookup = {
    taxonQid: null,
    statusQid: null,
    updatedAt: null,
    imageFilename: null,
    label: null,
  };
  const pageUrl =
    `${WIKIPEDIA}?action=query&titles=${encodeURIComponent(nameEn)}` +
    `&prop=pageprops&redirects=1&format=json`;
  const page = await fetchJson<WikipediaResponse>(pageUrl);
  const pages = page.query?.pages ?? {};
  const qid = Object.values(pages).map((entry) => entry.pageprops?.wikibase_item).find(Boolean);
  if (!qid) return empty;

  const entityUrl =
    `${WIKIDATA}?action=wbgetentities&ids=${encodeURIComponent(qid)}` +
    `&props=claims|labels&languages=en&format=json`;
  const entity = await fetchJson<WikidataClaimsResponse>(entityUrl);
  const claims = entity.entities?.[qid]?.claims;
  const label = entity.entities?.[qid]?.labels?.en?.value ?? null;
  const statusClaims = claims?.P141 ?? [];
  const imageValue = claims?.P18?.[0]?.mainsnak?.datavalue?.value;
  const imageFilename =
    typeof imageValue === "string" && imageValue.trim() ? imageValue.trim() : null;
  if (!statusClaims.length) {
    return { taxonQid: qid, statusQid: null, updatedAt: null, imageFilename, label };
  }

  const preferred =
    statusClaims.find((claim) => claim.rank === "preferred") ??
    statusClaims.find((claim) => claim.rank !== "deprecated") ??
    statusClaims[0];
  const statusQid = qidFromSnak(preferred);
  const time = preferred.qualifiers?.P580?.[0]?.datavalue?.value?.time;
  return {
    taxonQid: qid,
    statusQid,
    updatedAt: time ? time.replace(/^\+/, "").slice(0, 10) : null,
    imageFilename,
    label,
  };
}

function emptyLookup(): WikidataLookup {
  return {
    taxonQid: null,
    statusQid: null,
    updatedAt: null,
    imageFilename: null,
    label: null,
  };
}

function lookupFromClaims(
  qid: string,
  claims: Record<string, WikibaseClaim[]> | undefined,
  label: string | null,
): WikidataLookup {
  const statusClaims = claims?.P141 ?? [];
  const imageValue = claims?.P18?.[0]?.mainsnak?.datavalue?.value;
  const imageFilename =
    typeof imageValue === "string" && imageValue.trim() ? imageValue.trim() : null;
  if (!statusClaims.length) {
    return { taxonQid: qid, statusQid: null, updatedAt: null, imageFilename, label };
  }
  const preferred =
    statusClaims.find((claim) => claim.rank === "preferred") ??
    statusClaims.find((claim) => claim.rank !== "deprecated") ??
    statusClaims[0];
  const time = preferred.qualifiers?.P580?.[0]?.datavalue?.value?.time;
  return {
    taxonQid: qid,
    statusQid: qidFromSnak(preferred),
    updatedAt: time ? time.replace(/^\+/, "").slice(0, 10) : null,
    imageFilename,
    label,
  };
}

interface WikipediaBatchResponse {
  query?: {
    normalized?: Array<{ from: string; to: string }>;
    redirects?: Array<{ from: string; to: string }>;
    pages?: Record<
      string,
      { title?: string; missing?: string; pageprops?: { wikibase_item?: string } }
    >;
  };
}

interface WikidataBatchClaimsResponse {
  entities?: Record<
    string,
    { claims?: Record<string, WikibaseClaim[]>; labels?: Record<string, { value?: string }> }
  >;
}

/**
 * Resolves many species in two requests per 50 titles instead of two requests
 * per species. Titles are matched through Wikipedia normalization and redirects
 * so scientific names resolve to common-name articles.
 */
export async function lookupWikidataBatch(
  names: string[],
): Promise<Map<string, WikidataLookup>> {
  const result = new Map<string, WikidataLookup>();
  for (const name of names) result.set(name, emptyLookup());

  const unique = [...new Set(names.map((name) => name.trim()).filter(Boolean))];
  const qidByName = new Map<string, string>();

  for (let offset = 0; offset < unique.length; offset += 50) {
    const batch = unique.slice(offset, offset + 50);
    const pageUrl =
      `${WIKIPEDIA}?action=query&titles=${encodeURIComponent(batch.join("|"))}` +
      `&prop=pageprops&redirects=1&format=json`;
    const page = await fetchJson<WikipediaBatchResponse>(pageUrl);
    const normalized = new Map(
      (page.query?.normalized ?? []).map((entry) => [entry.from.toLowerCase(), entry.to]),
    );
    const redirects = new Map(
      (page.query?.redirects ?? []).map((entry) => [entry.from.toLowerCase(), entry.to]),
    );
    const qidByTitle = new Map<string, string>();
    for (const entry of Object.values(page.query?.pages ?? {})) {
      const qid = entry.pageprops?.wikibase_item;
      if (entry.title && qid) qidByTitle.set(entry.title.toLowerCase(), qid);
    }

    for (const name of batch) {
      let title = name;
      for (let hop = 0; hop < 3; hop += 1) {
        const normalizedTitle = normalized.get(title.toLowerCase()) ?? title;
        const redirectedTitle = redirects.get(normalizedTitle.toLowerCase()) ?? normalizedTitle;
        if (redirectedTitle === title) break;
        title = redirectedTitle;
      }
      const qid = qidByTitle.get(title.toLowerCase());
      if (qid) qidByName.set(name, qid);
    }
  }

  const qids = [...new Set(qidByName.values())];
  const lookupByQid = new Map<string, WikidataLookup>();
  for (let offset = 0; offset < qids.length; offset += 50) {
    const batch = qids.slice(offset, offset + 50);
    const entity = await fetchJson<WikidataBatchClaimsResponse>(
      `${WIKIDATA}?action=wbgetentities&ids=${encodeURIComponent(batch.join("|"))}` +
        `&props=claims|labels&languages=en&format=json`,
    );
    for (const [qid, entityValue] of Object.entries(entity.entities ?? {})) {
      lookupByQid.set(
        qid,
        lookupFromClaims(qid, entityValue.claims, entityValue.labels?.en?.value ?? null),
      );
    }
  }

  for (const name of unique) {
    const qid = qidByName.get(name);
    result.set(name, qid ? lookupByQid.get(qid) ?? emptyLookup() : emptyLookup());
  }
  return result;
}

export async function getStatusLabels(qids: string[]): Promise<Map<string, string>> {
  const unique = [...new Set(qids.filter(Boolean))];
  const labels = new Map<string, string>();

  // MediaWiki accepts at most 50 entity ids per request.
  for (let offset = 0; offset < unique.length; offset += 50) {
    const batch = unique.slice(offset, offset + 50);
    const data = await fetchJson<WikidataLabelsResponse>(
      `${WIKIDATA}?action=wbgetentities&ids=${encodeURIComponent(batch.join("|"))}` +
        `&props=labels&languages=en&format=json`,
    );
    for (const [qid, entity] of Object.entries(data.entities ?? {})) {
      const label = entity.labels?.en?.value;
      if (label) labels.set(qid, label);
    }
  }
  return labels;
}

export function toWikidataStatus(
  lookup: WikidataLookup,
  labels: Map<string, string>,
): WikidataStatus {
  const label = lookup.statusQid ? labels.get(lookup.statusQid) ?? null : null;
  return {
    qid: lookup.taxonQid,
    label,
    category: categoryFromLabel(label),
    updatedAt: lookup.updatedAt,
    url: lookup.taxonQid
      ? `https://www.wikidata.org/wiki/${lookup.taxonQid}#P141`
      : null,
    imageFilename: lookup.imageFilename,
  };
}
