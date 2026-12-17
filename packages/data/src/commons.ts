import { fetchJson } from "./http";
import type { SyncedAsset } from "./types";

const COMMONS = "https://commons.wikimedia.org/w/api.php";

interface CommonsResponse {
  query?: {
    pages?: Record<
      string,
      {
        index?: number;
        title?: string;
        imageinfo?: Array<{
          url?: string;
          thumburl?: string;
          descriptionurl?: string;
          extmetadata?: Record<string, { value?: string }>;
        }>;
      }
    >;
  };
}

function clean(value: string | undefined): string {
  if (!value) return "";
  return value
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Resolves a Wikidata P18 image through the Commons API so license and credit
 * are real, not guessed. Used only when GBIF has no reusable media.
 */
export async function getCommonsImage(filename: string): Promise<SyncedAsset | null> {
  const title = filename.startsWith("File:") ? filename : `File:${filename}`;
  const data = await fetchJson<CommonsResponse>(
    `${COMMONS}?action=query&titles=${encodeURIComponent(title)}` +
      `&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=900&format=json`,
  );
  const info = Object.values(data.query?.pages ?? {})[0]?.imageinfo?.[0];
  if (!info?.url && !info?.thumburl) return null;
  const meta = info.extmetadata ?? {};
  return {
    url: info.thumburl ?? (info.url as string),
    credit: `${clean(meta.Artist?.value) || "Wikimedia Commons"} / Wikimedia Commons`,
    license: clean(meta.LicenseShortName?.value) || "See file page",
    sourceUrl:
      info.descriptionurl ??
      `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`,
    source: "Wikimedia Commons (Wikidata P18)",
  };
}

const PHOTO_FILE = /\.(jpe?g|png|webp)$/i;
const GENERIC_WORDS = new Set([
  "greater",
  "lesser",
  "common",
  "northern",
  "southern",
  "eastern",
  "western",
  "giant",
  "dwarf",
  "small",
  "large",
  "tiger",
  "lion",
  "leopard",
  "elephant",
  "rhino",
  "rhinoceros",
  "bear",
  "wolf",
  "deer",
  "frog",
  "skink",
  "lizard",
  "salamander",
  "snake",
  "turtle",
  "tortoise",
  "shark",
  "ray",
  "dolphin",
  "whale",
  "bird",
  "fish",
  "monkey",
  "ape",
  "gorilla",
  "panda",
  "fox",
  "cat",
  "dog",
  "bat",
  "rat",
  "mouse",
  "squirrel",
]);

/**
 * Commons search is fuzzy, so a result only counts when its file title names
 * the species (binomial, species epithet for binomials, or a distinctive
 * common-name word).
 */
function titleMatches(
  title: string,
  scientificName: string,
  commonName: string | null,
): boolean {
  const haystack = title.toLowerCase();
  const parts = scientificName.trim().split(/\s+/);
  const full = scientificName.trim().toLowerCase();
  if (parts.length >= 3) {
    // Subspecies must match the full trinomial; the parent binomial alone
    // would accept a photo of a different subspecies.
    if (haystack.includes(full)) return true;
  } else {
    const binomial = parts.slice(0, 2).join(" ").toLowerCase();
    if (binomial && haystack.includes(binomial)) return true;
    const epithet = parts[1]?.toLowerCase() ?? "";
    if (epithet.length >= 6 && haystack.includes(epithet)) return true;
  }
  const words = (commonName ?? "")
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((word) => word.length >= 4 && !GENERIC_WORDS.has(word));
  return words.some((word) => haystack.includes(word));
}

/**
 * Last-resort image discovery for species without a Wikidata P18 or reusable
 * GBIF media. Searches Commons file pages by scientific and common name and
 * returns the first bitmap photo whose title matches the species; Commons
 * hosts free licenses only.
 */
export async function searchCommonsImage(
  scientificName: string,
  commonName?: string | null,
): Promise<SyncedAsset | null> {
  if (!scientificName.trim()) return null;
  const queries = [
    ...new Set(
      [scientificName, commonName ?? ""]
        .map((value) => value.trim())
        .filter(Boolean),
    ),
  ];
  for (const query of queries) {
    const data = await fetchJson<CommonsResponse>(
      `${COMMONS}?action=query&generator=search` +
        `&gsrsearch=${encodeURIComponent(query)}&gsrnamespace=6&gsrlimit=12` +
        `&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=900&format=json`,
    );
    const pages = Object.values(data.query?.pages ?? {})
      .filter(
        (page) =>
          page.title &&
          PHOTO_FILE.test(page.title) &&
          titleMatches(page.title, scientificName, commonName ?? null),
      )
      .sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
    for (const page of pages) {
      const info = page.imageinfo?.[0];
      if (!info?.url && !info?.thumburl) continue;
      const meta = info.extmetadata ?? {};
      return {
        url: info.thumburl ?? (info.url as string),
        credit: `${clean(meta.Artist?.value) || "Wikimedia Commons"} / Wikimedia Commons`,
        license: clean(meta.LicenseShortName?.value) || "See file page",
        sourceUrl:
          info.descriptionurl ??
          `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title as string)}`,
        source: "Wikimedia Commons (search)",
      };
    }
  }
  return null;
}
