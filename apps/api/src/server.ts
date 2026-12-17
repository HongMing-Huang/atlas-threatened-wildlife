import "./env";
import { serve } from "@hono/node-server";
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { streamSSE } from "hono/streaming";
import { CATEGORY_LABEL, TAXON_LABEL, hasIucnToken, type Taxon } from "@atlas/data";
import { adminConfigured, requireAdmin } from "./auth";
import { pool } from "./db";
import { subscribe } from "./events";
import { getSyncState, isSyncing, runSync, syncIntervalMinutes } from "./sync-service";

export const app = new Hono();

app.use(
  "*",
  cors({
    origin: "*",
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
  }),
);

type ReleaseRow = {
  id: string;
  label: string;
  source: string;
  status: string;
  species_count: number;
  request_count: number;
  started_at: string | null;
  published_at: string;
  withdrawn_at: string | null;
  notes: string | null;
};

function toRelease(row: ReleaseRow) {
  return {
    id: row.id,
    label: row.label,
    source: row.source,
    status: row.status,
    speciesCount: row.species_count,
    requestCount: row.request_count,
    startedAt: row.started_at,
    publishedAt: row.published_at,
    withdrawnAt: row.withdrawn_at,
    notes: row.notes,
  };
}

async function resolveRelease(explicit?: string): Promise<ReleaseRow | null> {
  if (explicit && explicit !== "latest") {
    const result = await pool.query<ReleaseRow>(
      "SELECT * FROM atlas.release WHERE id = $1",
      [explicit],
    );
    return result.rows[0] ?? null;
  }
  const result = await pool.query<ReleaseRow>(
    `SELECT * FROM atlas.release
     WHERE status = 'published'
     ORDER BY published_at DESC, id DESC LIMIT 1`,
  );
  return result.rows[0] ?? null;
}

async function previousRelease(before: ReleaseRow): Promise<ReleaseRow | null> {
  const result = await pool.query<ReleaseRow>(
    `SELECT * FROM atlas.release
     WHERE status = 'published' AND published_at < $1
     ORDER BY published_at DESC, id DESC LIMIT 1`,
    [before.published_at],
  );
  return result.rows[0] ?? null;
}

function text(value: string | undefined, max = 200): string {
  return (value ?? "").trim().slice(0, max);
}

function int(
  value: string | undefined,
  fallback: number,
  min: number,
  max: number,
): number {
  if (value === undefined || value.trim() === "") return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(Math.max(Math.trunc(parsed), min), max);
}

const CATEGORY_ORDER = `CASE %s WHEN 'CR' THEN 0 WHEN 'EN' THEN 1 WHEN 'VU' THEN 2 WHEN 'EW' THEN 3 WHEN 'NT' THEN 4 WHEN 'DD' THEN 5 WHEN 'LC' THEN 6 WHEN 'NE' THEN 7 ELSE 8 END`;

function categoryOrder(column: string): string {
  return CATEGORY_ORDER.replace("%s", column);
}

type MemberRow = {
  release_id: string;
  species_id: string;
  name_zh: string;
  name_en: string;
  scientific_name: string;
  taxon: string;
  category: string;
  category_source: string;
  category_source_url: string | null;
  category_updated_at: string | null;
  occurrence_count: number;
  country_count: number;
  trend: string | null;
  data_status: string;
  gbif_key: number | null;
  lat: number;
  lng: number;
  image_url: string | null;
  image_credit: string | null;
  image_license: string | null;
  image_source_url: string | null;
  total?: number;
};

function toMember(row: MemberRow) {
  return {
    id: row.species_id,
    nameEn: row.name_en,
    nameZh: row.name_zh,
    scientificName: row.scientific_name,
    taxon: row.taxon,
    category: row.category,
    categoryLabel: CATEGORY_LABEL[row.category as keyof typeof CATEGORY_LABEL] ?? row.category,
    categorySource: row.category_source,
    categorySourceUrl: row.category_source_url,
    categoryUpdatedAt: row.category_updated_at,
    occurrenceCount: row.occurrence_count,
    countryCount: row.country_count,
    trend: row.trend,
    dataStatus: row.data_status,
    gbifKey: row.gbif_key,
    lat: Number(row.lat),
    lng: Number(row.lng),
    image: row.image_url,
    imageCredit: row.image_credit,
    imageLicense: row.image_license,
    imageSourceUrl: row.image_source_url,
  };
}

interface CountryCount {
  code: string;
  name: string;
  occurrences: number;
}

async function countriesFor(
  releaseId: string,
  speciesIds: string[],
): Promise<Map<string, CountryCount[]>> {
  const map = new Map<string, CountryCount[]>();
  if (!speciesIds.length) return map;
  const result = await pool.query<{
    species_id: string;
    code: string;
    name: string;
    occurrences: number;
  }>(
    `SELECT rc.species_id, rc.country_code AS code,
            COALESCE(c.name_en, c.name_zh) AS name, rc.occurrences
     FROM atlas.release_country rc
     JOIN atlas.country c ON c.code = rc.country_code
     WHERE rc.release_id = $1 AND rc.species_id = ANY($2::text[])
     ORDER BY rc.occurrences DESC`,
    [releaseId, speciesIds],
  );
  for (const row of result.rows) {
    const list = map.get(row.species_id) ?? [];
    list.push({ code: row.code.trim(), name: row.name, occurrences: row.occurrences });
    map.set(row.species_id, list);
  }
  return map;
}

// ---------------------------------------------------------------- health & meta

app.get("/api/health", async (c) => {
  const started = Date.now();
  try {
    await pool.query("SELECT 1");
    const release = await resolveRelease();
    const sync = await getSyncState();
    return c.json({
      ok: true,
      database: "up",
      latencyMs: Date.now() - started,
      time: new Date().toISOString(),
      release: release ? { id: release.id, publishedAt: release.published_at } : null,
      sync: sync.latest,
      writers: adminConfigured() ? "enabled" : "disabled",
    });
  } catch (error) {
    return c.json(
      {
        ok: false,
        database: "down",
        error: error instanceof Error ? error.message : "unknown error",
      },
      503,
    );
  }
});

app.get("/api/meta", async (c) => {
  const release = await resolveRelease(text(c.req.query("release"), 80) || undefined);
  if (!release) {
    return c.json({ release: null, categories: {}, taxons: {}, countries: [], licenses: [], sources: [] });
  }
  const [categories, taxons, countries, licenses, sources, total, tracked] = await Promise.all([
    pool.query<{ category: string; count: number }>(
      `SELECT category, count(*)::int AS count FROM atlas.release_member
       WHERE release_id = $1 GROUP BY category`,
      [release.id],
    ),
    pool.query<{ taxon: string; count: number }>(
      `SELECT taxon, count(*)::int AS count FROM atlas.release_member
       WHERE release_id = $1 GROUP BY taxon ORDER BY count DESC`,
      [release.id],
    ),
    pool.query<{ code: string; name: string; count: number }>(
      `SELECT rc.country_code AS code, COALESCE(c.name_en, c.name_zh) AS name,
              count(DISTINCT rc.species_id)::int AS count
       FROM atlas.release_country rc
       JOIN atlas.country c ON c.code = rc.country_code
       WHERE rc.release_id = $1
       GROUP BY rc.country_code, c.name_en, c.name_zh
       ORDER BY count DESC, name`,
      [release.id],
    ),
    pool.query<{ license: string | null; count: number }>(
      `SELECT image_license AS license, count(*)::int AS count
       FROM atlas.release_member
       WHERE release_id = $1 AND image_license IS NOT NULL
       GROUP BY image_license ORDER BY count DESC`,
      [release.id],
    ),
    pool.query<{ source: string; count: number }>(
      `SELECT category_source AS source, count(*)::int AS count
       FROM atlas.release_member WHERE release_id = $1 GROUP BY category_source`,
      [release.id],
    ),
    pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM atlas.release_member WHERE release_id = $1`,
      [release.id],
    ),
    pool.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM atlas.tracked_species WHERE active`,
    ),
  ]);

  return c.json({
    release: toRelease(release),
    total: total.rows[0]?.count ?? 0,
    tracked: tracked.rows[0]?.count ?? 0,
    categories: Object.fromEntries(categories.rows.map((row) => [row.category, row.count])),
    taxons: Object.fromEntries(taxons.rows.map((row) => [row.taxon, row.count])),
    taxonLabels: TAXON_LABEL,
    countries: countries.rows,
    licenses: licenses.rows,
    sources: Object.fromEntries(sources.rows.map((row) => [row.source, row.count])),
    official: {
      gbif: "live",
      wikidata: "live",
      commons: "live",
      iucn: hasIucnToken() ? "configured" : "not-configured",
    },
    sync: await getSyncState(),
    writers: adminConfigured(),
  });
});

// -------------------------------------------------------------------- releases

app.get("/api/releases", async (c) => {
  const result = await pool.query<ReleaseRow & { change_count: number }>(
    `SELECT r.*,
            (SELECT count(*)::int FROM atlas.change_item ci WHERE ci.to_release = r.id) AS change_count
     FROM atlas.release r
     ORDER BY r.published_at DESC, r.id DESC`,
  );
  return c.json({
    items: result.rows.map((row) => ({ ...toRelease(row), changes: row.change_count })),
  });
});

app.get("/api/releases/:id", async (c) => {
  const result = await pool.query<ReleaseRow>("SELECT * FROM atlas.release WHERE id = $1", [
    c.req.param("id"),
  ]);
  if (!result.rows[0]) return c.json({ error: "release not found" }, 404);
  const changes = await pool.query(
    `SELECT kind, reason, count(*)::int AS count FROM atlas.change_item
     WHERE to_release = $1 GROUP BY kind, reason ORDER BY count DESC`,
    [result.rows[0].id],
  );
  return c.json({ item: { ...toRelease(result.rows[0]), changeGroups: changes.rows } });
});

// --------------------------------------------------------------------- catalog

app.get("/api/catalog", async (c) => {
  const q = text(c.req.query("q"), 120);
  const origin = text(c.req.query("origin"), 12).toLowerCase();
  const result = await pool.query<{
    id: string;
    gbif_key: string | null;
    scientific_name: string;
    name_en: string | null;
    name_zh: string | null;
    category_hint: string;
    taxon: string;
    origin: string;
    added_at: string;
  }>(
    `SELECT id, gbif_key, scientific_name, name_en, name_zh, category_hint, taxon, origin, added_at
     FROM atlas.tracked_species
     WHERE active
       AND ($1 = '' OR origin = $1)
       AND ($2 = '' OR scientific_name ILIKE $2 OR name_en ILIKE $2)
     ORDER BY CASE category_hint
       WHEN 'CR' THEN 0 WHEN 'EN' THEN 1 WHEN 'VU' THEN 2 ELSE 3 END,
       scientific_name
     LIMIT 500`,
    [origin, q ? `%${q}%` : ""],
  );
  return c.json({ total: result.rowCount, items: result.rows });
});

// --------------------------------------------------------------------- species

app.get("/api/species", async (c) => {
  const release = await resolveRelease(text(c.req.query("release"), 80) || undefined);
  if (!release) return c.json({ items: [], total: 0, release: null });
  const q = text(c.req.query("q"), 120);
  const category = text(c.req.query("category"), 4).toUpperCase();
  const taxon = text(c.req.query("taxon"), 20).toLowerCase();
  const country = text(c.req.query("country"), 3).toUpperCase();
  const level = text(c.req.query("level"), 4).toUpperCase();
  const limit = int(c.req.query("limit"), 60, 1, 500);
  const offset = int(c.req.query("offset"), 0, 0, 100_000);
  const activeCategory = category || level;

  const result = await pool.query<MemberRow>(
    `SELECT rm.*, count(*) OVER()::int AS total
     FROM atlas.release_member rm
     WHERE rm.release_id = $1
       AND ($2 = '' OR rm.category = $2)
       AND ($3 = '' OR rm.taxon = $3)
       AND ($4 = '' OR EXISTS (
         SELECT 1 FROM atlas.release_country rc
         WHERE rc.release_id = rm.release_id AND rc.species_id = rm.species_id
           AND rc.country_code = $4
       ))
       AND ($5 = '' OR rm.name_en ILIKE $5 OR rm.name_zh ILIKE $5 OR rm.scientific_name ILIKE $5)
     ORDER BY ${categoryOrder("rm.category")}, rm.occurrence_count DESC, rm.name_en
     LIMIT $6 OFFSET $7`,
    [release.id, activeCategory, taxon, country, q ? `%${q}%` : "", limit, offset],
  );

  const compact = c.req.query("compact") === "1";
  const ids = result.rows.map((row) => row.species_id);
  const countries = compact ? new Map() : await countriesFor(release.id, ids);
  return c.json({
    release: toRelease(release),
    total: result.rows[0]?.total ?? 0,
    items: result.rows.map((row) =>
      compact
        ? toMember(row)
        : {
            ...toMember(row),
            countries: countries.get(row.species_id) ?? [],
          },
    ),
  });
});

app.get("/api/species/:id", async (c) => {
  const id = c.req.param("id");
  const release = await resolveRelease(text(c.req.query("release"), 80) || undefined);
  if (!release) return c.json({ error: "no published release" }, 404);

  const member = await pool.query<MemberRow>(
    "SELECT * FROM atlas.release_member WHERE release_id = $1 AND species_id = $2",
    [release.id, id],
  );
  if (!member.rows[0]) return c.json({ error: "species not found in release" }, 404);

  const previous = await previousRelease(release);
  const [threats, countries, delta, changes] = await Promise.all([
    pool.query<{ label: string; position: number; code: string | null; severity: string | null; scope: string | null; source: string }>(
      `SELECT label, position, code, severity, scope, source
       FROM atlas.threat WHERE species_id = $1 ORDER BY position`,
      [id],
    ),
    countriesFor(release.id, [id]),
    previous
      ? pool.query<{ occurrence_count: number; category: string }>(
          `SELECT occurrence_count, category FROM atlas.release_member
           WHERE release_id = $1 AND species_id = $2`,
          [previous.id, id],
        )
      : Promise.resolve({ rows: [] as Array<{ occurrence_count: number; category: string }> }),
    pool.query(
      `SELECT ci.kind, ci.reason, ci.old_category, ci.new_category, ci.created_at,
              e.source AS evidence_source, e.url AS evidence_url, e.excerpt
       FROM atlas.change_item ci
       LEFT JOIN atlas.evidence e ON e.id = ci.evidence_id
       WHERE ci.species_id = $1 ORDER BY ci.created_at DESC LIMIT 10`,
      [id],
    ),
  ]);

  const row = member.rows[0];
  const speciesRow = await pool.query<{ habitat: string }>(
    "SELECT habitat FROM atlas.species WHERE id = $1",
    [id],
  );
  return c.json({
    release: toRelease(release),
    previousRelease: previous ? toRelease(previous) : null,
    item: {
      ...toMember(row),
      habitat: speciesRow.rows[0]?.habitat ?? null,
      threats: threats.rows,
      countries: countries.get(id) ?? [],
      previous: delta.rows[0]
        ? {
            category: delta.rows[0].category,
            occurrenceCount: delta.rows[0].occurrence_count,
            occurrenceDelta: row.occurrence_count - delta.rows[0].occurrence_count,
          }
        : null,
      changes: changes.rows,
    },
  });
});

// --------------------------------------------------------------------- regions

app.get("/api/regions", async (c) => {
  const release = await resolveRelease(text(c.req.query("release"), 80) || undefined);
  if (!release) return c.json({ items: [], release: null });
  const level = text(c.req.query("level"), 4).toUpperCase();
  const taxon = text(c.req.query("taxon"), 20).toLowerCase();

  const result = await pool.query<{
    code: string;
    name: string;
    name_zh: string | null;
    species_count: number;
    score: number;
    cr: number;
    en: number;
    vu: number;
    occurrences: number;
  }>(
    `SELECT rc.country_code AS code,
            COALESCE(c.name_en, c.name_zh) AS name,
            c.name_zh,
            count(DISTINCT rc.species_id)::int AS species_count,
            sum(CASE rm.category WHEN 'CR' THEN 3 WHEN 'EN' THEN 2 WHEN 'VU' THEN 1 ELSE 0 END)::int AS score,
            sum(CASE WHEN rm.category = 'CR' THEN 1 ELSE 0 END)::int AS cr,
            sum(CASE WHEN rm.category = 'EN' THEN 1 ELSE 0 END)::int AS en,
            sum(CASE WHEN rm.category = 'VU' THEN 1 ELSE 0 END)::int AS vu,
            sum(rc.occurrences)::int AS occurrences
     FROM atlas.release_country rc
     JOIN atlas.release_member rm
       ON rm.release_id = rc.release_id AND rm.species_id = rc.species_id
     JOIN atlas.country c ON c.code = rc.country_code
     WHERE rc.release_id = $1
       AND (($2 <> '' AND rm.category = $2) OR ($2 = '' AND rm.category IN ('CR', 'EN', 'VU')))
       AND ($3 = '' OR rm.taxon = $3)
     GROUP BY rc.country_code, c.name_en, c.name_zh
     ORDER BY score DESC, species_count DESC, name`,
    [release.id, level, taxon],
  );

  const topRegions = result.rows.slice(0, 24).map((row) => row.code);
  const topSpecies = topRegions.length
    ? await pool.query<{
        country_code: string;
        species_id: string;
        name_en: string;
        category: string;
        occurrence_count: number;
        rn: number;
      }>(
        `SELECT * FROM (
           SELECT rc.country_code, rm.species_id, rm.name_en, rm.category, rm.occurrence_count,
                  row_number() OVER (
                    PARTITION BY rc.country_code
                    ORDER BY ${categoryOrder("rm.category")}, rm.occurrence_count DESC
                  )::int AS rn
           FROM atlas.release_country rc
           JOIN atlas.release_member rm
             ON rm.release_id = rc.release_id AND rm.species_id = rc.species_id
           WHERE rc.release_id = $1 AND rc.country_code = ANY($2::text[])
         ) ranked WHERE rn <= 3`,
        [release.id, topRegions],
      )
    : { rows: [] };

  return c.json({
    release: toRelease(release),
    items: result.rows.map((row) => ({
      code: row.code.trim(),
      name: row.name,
      nameZh: row.name_zh,
      speciesCount: row.species_count,
      score: row.score,
      categories: { CR: row.cr, EN: row.en, VU: row.vu },
      occurrences: row.occurrences,
      topSpecies: topSpecies.rows
        .filter((species) => species.country_code === row.code)
        .map((species) => ({
          id: species.species_id,
          nameEn: species.name_en,
          category: species.category,
          occurrenceCount: species.occurrence_count,
        })),
    })),
  });
});

// --------------------------------------------------------------------- points

app.get("/api/points", async (c) => {
  const release = await resolveRelease(text(c.req.query("release"), 80) || undefined);
  if (!release) return c.json({ release: null, species: [], points: [] });
  const level = text(c.req.query("level"), 4).toUpperCase();
  const taxon = text(c.req.query("taxon"), 20).toLowerCase();
  const country = text(c.req.query("country"), 3).toUpperCase();

  const rows = await pool.query<{
    species_id: string;
    lat: number;
    lng: number;
    category: string;
    name_en: string;
  }>(
    `SELECT p.species_id, p.lat, p.lng, m.category, m.name_en
     FROM atlas.release_point p
     JOIN atlas.release_member m
       ON m.release_id = p.release_id AND m.species_id = p.species_id
     WHERE p.release_id = $1
       AND ($2 = '' OR m.category = $2)
       AND ($3 = '' OR m.taxon = $3)
       AND ($4 = '' OR EXISTS (
         SELECT 1 FROM atlas.release_country rc
         WHERE rc.release_id = p.release_id AND rc.species_id = p.species_id
           AND rc.country_code = $4
       ))
     LIMIT 40000`,
    [release.id, level, taxon, country],
  );

  const index = new Map<string, number>();
  const species: Array<{ id: string; nameEn: string; category: string }> = [];
  const points: Array<[number, number, number]> = [];
  for (const row of rows.rows) {
    let position = index.get(row.species_id);
    if (position === undefined) {
      position = species.length;
      index.set(row.species_id, position);
      species.push({ id: row.species_id, nameEn: row.name_en, category: row.category });
    }
    points.push([Number(row.lat), Number(row.lng), position]);
  }

  return c.json({ release: toRelease(release), species, points });
});

// ----------------------------------------------------------------- leaderboard

app.get("/api/leaderboard", async (c) => {
  const release = await resolveRelease(text(c.req.query("release"), 80) || undefined);
  if (!release) return c.json({ board: null, release: null, items: [] });
  const board = text(c.req.query("board"), 12) || "region";
  const level = text(c.req.query("level"), 4).toUpperCase();
  const taxon = text(c.req.query("taxon"), 20).toLowerCase();
  const q = text(c.req.query("q"), 120);
  const limit = int(c.req.query("limit"), 20, 1, 100);
  const offset = int(c.req.query("offset"), 0, 0, 10_000);
  const previous = await previousRelease(release);

  if (board === "species") {
    const result = await pool.query<MemberRow & { threat_count: number; previous_occurrence: number | null; previous_category: string | null }>(
      `SELECT rm.*,
              (SELECT count(*)::int FROM atlas.threat t WHERE t.species_id = rm.species_id) AS threat_count,
              prev.occurrence_count AS previous_occurrence,
              prev.category AS previous_category,
              count(*) OVER()::int AS total
       FROM atlas.release_member rm
       LEFT JOIN atlas.release_member prev
         ON prev.release_id = $2 AND prev.species_id = rm.species_id
       WHERE rm.release_id = $1
         AND (($3 <> '' AND rm.category = $3) OR ($3 = '' AND rm.category IN ('CR', 'EN', 'VU')))
         AND ($4 = '' OR rm.taxon = $4)
         AND ($5 = '' OR rm.name_en ILIKE $5 OR rm.name_zh ILIKE $5 OR rm.scientific_name ILIKE $5)
       ORDER BY ${categoryOrder("rm.category")}, rm.occurrence_count DESC, rm.name_en
       LIMIT $6 OFFSET $7`,
      [release.id, previous?.id ?? null, level, taxon, q ? `%${q}%` : "", limit, offset],
    );
    const countries = await countriesFor(
      release.id,
      result.rows.map((row) => row.species_id),
    );
    return c.json({
      board,
      release: toRelease(release),
      previousRelease: previous ? toRelease(previous) : null,
      total: result.rows[0]?.total ?? 0,
      items: result.rows.map((row, index) => ({
        rank: offset + index + 1,
        ...toMember(row),
        threatCount: row.threat_count,
        previousOccurrenceCount: row.previous_occurrence,
        occurrenceDelta:
          row.previous_occurrence === null ? null : row.occurrence_count - row.previous_occurrence,
        previousCategory: row.previous_category,
        countries: countries.get(row.species_id) ?? [],
      })),
    });
  }

  if (board === "taxon") {
    const result = await pool.query<{
      taxon: string;
      species_count: number;
      cr: number;
      en: number;
      vu: number;
      occurrences: number;
    }>(
      `SELECT taxon, count(*)::int AS species_count,
              sum(CASE WHEN category = 'CR' THEN 1 ELSE 0 END)::int AS cr,
              sum(CASE WHEN category = 'EN' THEN 1 ELSE 0 END)::int AS en,
              sum(CASE WHEN category = 'VU' THEN 1 ELSE 0 END)::int AS vu,
              sum(occurrence_count)::int AS occurrences
       FROM atlas.release_member
       WHERE release_id = $1
         AND (($2 <> '' AND category = $2) OR ($2 = '' AND category IN ('CR', 'EN', 'VU')))
       GROUP BY taxon ORDER BY cr DESC, en DESC, species_count DESC`,
      [release.id, level],
    );
    return c.json({
      board,
      release: toRelease(release),
      total: result.rows.length,
      items: result.rows.map((row, index) => ({
        rank: index + 1,
        taxon: row.taxon,
        label: TAXON_LABEL[row.taxon as Taxon] ?? row.taxon,
        speciesCount: row.species_count,
        categories: { CR: row.cr, EN: row.en, VU: row.vu },
        occurrences: row.occurrences,
      })),
    });
  }

  const regions = await pool.query<{
    code: string;
    name: string;
    species_count: number;
    score: number;
    cr: number;
    en: number;
    vu: number;
    occurrences: number;
    total: number;
  }>(
    `SELECT rc.country_code AS code, COALESCE(c.name_en, c.name_zh) AS name,
            count(DISTINCT rc.species_id)::int AS species_count,
            sum(CASE rm.category WHEN 'CR' THEN 3 WHEN 'EN' THEN 2 WHEN 'VU' THEN 1 ELSE 0 END)::int AS score,
            sum(CASE WHEN rm.category = 'CR' THEN 1 ELSE 0 END)::int AS cr,
            sum(CASE WHEN rm.category = 'EN' THEN 1 ELSE 0 END)::int AS en,
            sum(CASE WHEN rm.category = 'VU' THEN 1 ELSE 0 END)::int AS vu,
            sum(rc.occurrences)::int AS occurrences,
            count(*) OVER()::int AS total
     FROM atlas.release_country rc
     JOIN atlas.release_member rm
       ON rm.release_id = rc.release_id AND rm.species_id = rc.species_id
     JOIN atlas.country c ON c.code = rc.country_code
     WHERE rc.release_id = $1
       AND (($2 <> '' AND rm.category = $2) OR ($2 = '' AND rm.category IN ('CR', 'EN', 'VU')))
       AND ($3 = '' OR rm.taxon = $3)
       AND ($4 = '' OR c.name_en ILIKE $4 OR c.name_zh ILIKE $4 OR rc.country_code ILIKE $4)
     GROUP BY rc.country_code, c.name_en, c.name_zh
     ORDER BY score DESC, species_count DESC, name
     LIMIT $5 OFFSET $6`,
    [release.id, level, taxon, q ? `%${q}%` : "", limit, offset],
  );
  return c.json({
    board: "region",
    release: toRelease(release),
    previousRelease: previous ? toRelease(previous) : null,
    total: regions.rows[0]?.total ?? 0,
    items: regions.rows.map((row, index) => ({
      rank: offset + index + 1,
      code: row.code.trim(),
      name: row.name,
      speciesCount: row.species_count,
      score: row.score,
      categories: { CR: row.cr, EN: row.en, VU: row.vu },
      occurrences: row.occurrences,
    })),
  });
});

// ------------------------------------------------------------------ comparison

app.get("/api/comparison", async (c) => {
  const requestedTo = text(c.req.query("to"), 80);
  const requestedFrom = text(c.req.query("from"), 80);

  if (!requestedTo && !requestedFrom) {
    // Default to the most recent pair that actually recorded a change, so the
    // page never opens on a pair where only identical re-syncs sit next to each other.
    const pair = await pool.query<{ from_release: string; to_release: string }>(
      `SELECT from_release, to_release FROM atlas.change_item
       ORDER BY created_at DESC LIMIT 1`,
    );
    if (pair.rows[0]) {
      const [fromRelease, toRelease] = await Promise.all([
        resolveRelease(pair.rows[0].from_release),
        resolveRelease(pair.rows[0].to_release),
      ]);
      if (fromRelease && toRelease) {
        return respondWithComparison(c, fromRelease, toRelease);
      }
    }
  }

  const published = await pool.query<ReleaseRow>(
    `SELECT * FROM atlas.release WHERE status = 'published'
     ORDER BY published_at DESC, id DESC LIMIT 2`,
  );
  const to = requestedTo ? await resolveRelease(requestedTo) : published.rows[0] ?? null;
  const from = requestedFrom
    ? await resolveRelease(requestedFrom)
    : published.rows[1] ?? null;

  if (!to) return c.json({ state: "no_release", from: null, to: null, items: [] });
  if (!from || from.id === to.id) {
    return c.json({
      state: "single_release",
      from: from ? toRelease(from) : null,
      to: toRelease(to),
      counts: null,
      groups: [],
      items: [],
      total: 0,
    });
  }
  return respondWithComparison(c, from, to);
});

async function respondWithComparison(
  c: Context,
  from: ReleaseRow,
  to: ReleaseRow,
) {
  const level = text(c.req.query("level"), 4).toUpperCase();
  const reason = text(c.req.query("reason"), 40);
  const limit = int(c.req.query("limit"), 20, 1, 100);
  const offset = int(c.req.query("offset"), 0, 0, 10_000);

  const [counts, groups, items, totals] = await Promise.all([
    pool.query<{ release_id: string; category: string; count: number }>(
      `SELECT release_id, category, count(*)::int AS count
       FROM atlas.release_member
       WHERE release_id = ANY($1::text[])
       GROUP BY release_id, category`,
      [[from.id, to.id]],
    ),
    pool.query<{ kind: string; reason: string; count: number }>(
      `SELECT kind, reason, count(*)::int AS count
       FROM atlas.change_item
       WHERE from_release = $1 AND to_release = $2
       GROUP BY kind, reason ORDER BY count DESC`,
      [from.id, to.id],
    ),
    pool.query(
      `SELECT ci.kind, ci.reason, ci.old_category, ci.new_category,
              ci.old_occurrence, ci.new_occurrence, ci.species_id,
              rm.name_en, rm.name_zh, rm.scientific_name, rm.taxon, rm.image_url,
              e.source AS evidence_source, e.url AS evidence_url, e.excerpt,
              count(*) OVER()::int AS total
       FROM atlas.change_item ci
       JOIN atlas.release_member rm
         ON rm.release_id = ci.to_release AND rm.species_id = ci.species_id
       LEFT JOIN atlas.evidence e ON e.id = ci.evidence_id
       WHERE ci.from_release = $1 AND ci.to_release = $2
         AND ($3 = '' OR ci.old_category = $3 OR ci.new_category = $3)
         AND ($4 = '' OR ci.reason = $4)
       ORDER BY ci.kind, ${categoryOrder("COALESCE(ci.new_category, ci.old_category)")}, rm.name_en
       LIMIT $5 OFFSET $6`,
      [from.id, to.id, level, reason, limit, offset],
    ),
    Promise.all([
      pool.query<{ count: number; occurrences: number }>(
        `SELECT count(*)::int AS count, COALESCE(sum(occurrence_count),0)::int AS occurrences
         FROM atlas.release_member WHERE release_id = $1`,
        [from.id],
      ),
      pool.query<{ count: number; occurrences: number }>(
        `SELECT count(*)::int AS count, COALESCE(sum(occurrence_count),0)::int AS occurrences
         FROM atlas.release_member WHERE release_id = $1`,
        [to.id],
      ),
    ]),
  ]);

  const categoryCounts = (releaseId: string) => {
    const result: Record<string, number> = {};
    for (const row of counts.rows.filter((entry) => entry.release_id === releaseId)) {
      result[row.category] = row.count;
    }
    return result;
  };

  return c.json({
    state: "ok",
    from: toRelease(from),
    to: toRelease(to),
    totals: {
      from: { species: totals[0].rows[0]?.count ?? 0, occurrences: totals[0].rows[0]?.occurrences ?? 0 },
      to: { species: totals[1].rows[0]?.count ?? 0, occurrences: totals[1].rows[0]?.occurrences ?? 0 },
    },
    counts: { from: categoryCounts(from.id), to: categoryCounts(to.id) },
    groups: groups.rows,
    total: (items.rows[0] as { total?: number } | undefined)?.total ?? 0,
    items: items.rows,
  });
}

// --------------------------------------------------------------- contributions

const CONTRIBUTION_FIELDS = new Set([
  "habitat",
  "image",
  "threat",
  "name",
  "description",
  "distribution",
]);

app.get("/api/contributions", async (c) => {
  const status = text(c.req.query("status"), 12);
  const result = await pool.query(
    `SELECT ct.id, ct.species_id, COALESCE(rm.name_en, s.name_en) AS species_name,
            ct.field, ct.current_value, ct.proposed_value, ct.note, ct.source_url,
            ct.status, ct.reviewer, ct.reviewed_at, ct.created_at
     FROM atlas.contribution ct
     LEFT JOIN atlas.species s ON s.id = ct.species_id
     LEFT JOIN LATERAL (
       SELECT name_en FROM atlas.release_member
       WHERE species_id = ct.species_id
       ORDER BY release_id DESC LIMIT 1
     ) rm ON true
     WHERE ($1 = '' OR ct.status = $1)
     ORDER BY ct.created_at DESC LIMIT 50`,
    [status],
  );
  return c.json({ items: result.rows });
});

app.post("/api/contributions", requireAdmin, async (c) => {
  const body = await c.req.json().catch(() => null);
  if (!body || typeof body !== "object") {
    return c.json({ error: "invalid JSON body" }, 400);
  }
  const speciesId = text(typeof body.speciesId === "string" ? body.speciesId : "", 80);
  const field = text(typeof body.field === "string" ? body.field : "", 40);
  const proposedValue = text(typeof body.proposedValue === "string" ? body.proposedValue : "", 500);
  const currentValue = text(typeof body.currentValue === "string" ? body.currentValue : "", 500) || null;
  const note = text(typeof body.note === "string" ? body.note : "", 1000) || null;
  const sourceUrl = text(typeof body.sourceUrl === "string" ? body.sourceUrl : "", 500);

  if (!speciesId || !field || !proposedValue) {
    return c.json({ error: "speciesId, field and proposedValue are required" }, 400);
  }
  if (!CONTRIBUTION_FIELDS.has(field)) {
    return c.json({ error: `field must be one of: ${[...CONTRIBUTION_FIELDS].join(", ")}` }, 400);
  }
  if (!/^https?:\/\//i.test(sourceUrl)) {
    return c.json({ error: "sourceUrl must be an http(s) URL" }, 400);
  }
  const species = await pool.query("SELECT 1 FROM atlas.species WHERE id = $1", [speciesId]);
  if (species.rowCount === 0) {
    return c.json({ error: "species not found" }, 404);
  }
  const result = await pool.query(
    `INSERT INTO atlas.contribution
       (species_id, field, current_value, proposed_value, note, source_url)
     VALUES ($1,$2,$3,$4,$5,$6)
     RETURNING id, species_id, field, current_value, proposed_value, note, source_url, status, created_at`,
    [speciesId, field, currentValue, proposedValue, note, sourceUrl],
  );
  return c.json({ item: result.rows[0] }, 201);
});

app.post("/api/contributions/:id/review", requireAdmin, async (c) => {
  const id = int(c.req.param("id"), 0, 1, Number.MAX_SAFE_INTEGER);
  const body = await c.req.json().catch(() => null);
  const status =
    body && typeof body === "object" && typeof body.status === "string"
      ? text(body.status, 12)
      : "";
  if (status !== "approved" && status !== "rejected") {
    return c.json({ error: "status must be approved or rejected" }, 400);
  }
  const result = await pool.query(
    `UPDATE atlas.contribution
     SET status = $1, reviewer = 'admin', reviewed_at = now()
     WHERE id = $2
     RETURNING id, status, reviewer, reviewed_at`,
    [status, id],
  );
  if (!result.rowCount) return c.json({ error: "contribution not found" }, 404);
  return c.json({ item: result.rows[0] });
});

// ------------------------------------------------------------------------ sync

app.get("/api/sync/status", async (c) => {
  return c.json({ ...(await getSyncState()), writers: adminConfigured() });
});

app.post("/api/sync", requireAdmin, async (c) => {
  if (isSyncing()) return c.json({ error: "a sync is already running" }, 409);
  runSync("manual").catch((error) => {
    console.error("[sync] manual run failed:", error);
  });
  return c.json({ accepted: true, intervalMinutes: syncIntervalMinutes() }, 202);
});

app.get("/api/events", (c) =>
  streamSSE(c, async (stream) => {
    let closed = false;
    const unsubscribe = subscribe((event, payload) => {
      void stream.writeSSE({ event, data: JSON.stringify(payload) }).catch(() => undefined);
    });
    stream.onAbort(() => {
      closed = true;
      unsubscribe();
    });
    await stream.writeSSE({
      event: "hello",
      data: JSON.stringify({ now: new Date().toISOString(), writers: adminConfigured() }),
    });
    while (!closed) {
      await stream.sleep(25_000).catch(() => {
        closed = true;
      });
      if (closed) break;
      const delivered = await stream
        .writeSSE({ event: "ping", data: "{}" })
        .then(() => true)
        .catch(() => false);
      if (!delivered) break;
    }
  }),
);

// ------------------------------------------------------------- compatibility

app.get("/api/stats", async (c) => {
  const release = await resolveRelease();
  if (!release) return c.json({ release: null });
  const meta = await pool.query<{ category: string; count: number }>(
    `SELECT category, count(*)::int AS count FROM atlas.release_member
     WHERE release_id = $1 GROUP BY category`,
    [release.id],
  );
  const assets = await pool.query<{ count: number }>(
    `SELECT count(*)::int AS count FROM atlas.release_member
     WHERE release_id = $1 AND image_url IS NOT NULL`,
    [release.id],
  );
  return c.json({
    release: toRelease(release),
    categories: Object.fromEntries(meta.rows.map((row) => [row.category, row.count])),
    assets: assets.rows[0]?.count ?? 0,
  });
});

app.notFound((c) => c.json({ error: "not found" }, 404));
app.onError((error, c) => {
  console.error(error);
  return c.json({ error: "internal server error" }, 500);
});

// Scheduled ingestion. A Postgres advisory lock makes the tick safe when several
// replicas (or the local API) schedule the same interval against one database.
export async function runScheduledSync(): Promise<void> {
  if (isSyncing()) return;
  const client = await pool.connect();
  try {
    const lock = await client.query<{ locked: boolean }>(
      "SELECT pg_try_advisory_lock(hashtext('atlas.sync.scheduler')) AS locked",
    );
    if (!lock.rows[0]?.locked) return;
    await runSync("scheduled");
  } finally {
    await client
      .query("SELECT pg_advisory_unlock(hashtext('atlas.sync.scheduler'))")
      .catch(() => undefined);
    client.release();
  }
}

export function startSyncScheduler(): void {
  const interval = syncIntervalMinutes();
  if (interval <= 0) return;
  setInterval(() => {
    runScheduledSync().catch((error) => console.error("[sync] scheduled run failed:", error));
  }, interval * 60_000);
  console.log(`Scheduled live sync every ${interval} minutes`);
}

// Embedded deployments (prod-server.ts) import this module for its `app` and own
// the HTTP server; they set ATLAS_EMBEDDED=1 so this bootstrap stays idle.
if (process.env.ATLAS_EMBEDDED !== "1") {
  const port = Number(process.env.PORT ?? 8787);
  const server = serve({ fetch: app.fetch, port }, (info) => {
    console.log(`Atlas API listening on http://127.0.0.1:${info.port}`);
  });

  startSyncScheduler();

  process.on("SIGTERM", () => server.close());
  process.on("SIGINT", () => server.close());
}
