import "../src/env";
import { Client } from "pg";
import {
  getRequestCount,
  getStatusLabels,
  lookupIucn,
  lookupWikidataBatch,
  mapLimit,
  resetRequestCount,
  toWikidataStatus,
  type IucnStatus,
} from "@atlas/data";
import { diffReleases } from "../src/releases";

/**
 * Reuses the occurrence data of the latest published release and refreshes
 * conservation statuses from the IUCN Red List API. This is much cheaper than
 * a full GBIF re-ingest and keeps the release history immutable.
 */
const client = new Client({
  connectionString: process.env.DATABASE_URL ?? "postgresql://localhost:5432/atlas",
});
await client.connect();

function normalizeDate(value: string | null): string | null {
  if (!value) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? match[0] : null;
}

try {
  const previous = await client.query<{ id: string }>(
    `SELECT id FROM atlas.release WHERE status='published'
     ORDER BY published_at DESC, id DESC LIMIT 1`,
  );
  const previousId = previous.rows[0]?.id;
  if (!previousId) throw new Error("no published release to refresh");

  const members = await client.query<{ species_id: string; scientific_name: string }>(
    `SELECT species_id, scientific_name FROM atlas.release_member
     WHERE release_id=$1 ORDER BY species_id`,
    [previousId],
  );

  const cached = await client.query<{
    scientific_name: string;
    category: string;
    assessment_id: string | null;
    url: string | null;
    assessed_on: string | null;
  }>(
    `SELECT scientific_name, category, assessment_id, url, assessed_on
     FROM atlas.iucn_cache WHERE fetched_at > now() - interval '30 days'`,
  );
  const cache = new Map<string, IucnStatus>(
    cached.rows.map((row) => [
      row.scientific_name,
      {
        category: row.category as IucnStatus["category"],
        updatedAt: row.assessed_on,
        url: row.url,
        assessmentId: row.assessment_id,
      },
    ]),
  );

  resetRequestCount();
  const results = await mapLimit(members.rows, 4, async (row) => {
    const hit = cache.get(row.scientific_name);
    if (hit?.category) return { row, status: hit, fetched: false };
    try {
      const status = await lookupIucn(row.scientific_name);
      return { row, status, fetched: true };
    } catch {
      return { row, status: null, fetched: false };
    }
  });

  for (const result of results) {
    if (!result.fetched || !result.status?.category) continue;
    await client.query(
      `INSERT INTO atlas.iucn_cache
         (scientific_name, category, assessment_id, url, assessed_on, fetched_at)
       VALUES ($1,$2,$3,$4,$5, now())
       ON CONFLICT (scientific_name) DO UPDATE SET
         category = EXCLUDED.category,
         assessment_id = EXCLUDED.assessment_id,
         url = EXCLUDED.url,
         assessed_on = EXCLUDED.assessed_on,
         fetched_at = now()`,
      [
        result.row.scientific_name,
        result.status.category,
        result.status.assessmentId,
        result.status.url,
        normalizeDate(result.status.updatedAt),
      ],
    );
  }

  const matched = results.filter((result) => result.status?.category).length;

  // Species without an IUCN assessment fall back to Wikidata P141 rather than
  // keeping a category inferred from GBIF occurrence records.
  const unmatched = results.filter((result) => !result.status?.category);
  const wikidataFallbacks = new Map<
    string,
    { category: string; url: string | null; updatedAt: string | null }
  >();
  if (unmatched.length) {
    const lookups = await lookupWikidataBatch(
      unmatched.map((result) => result.row.scientific_name),
    );
    const statusQids = [...new Set(
      [...lookups.values()]
        .map((lookup) => lookup.statusQid)
        .filter((qid): qid is string => Boolean(qid)),
    )];
    const labels = await getStatusLabels(statusQids);
    for (const result of unmatched) {
      const lookup = lookups.get(result.row.scientific_name);
      if (!lookup) continue;
      const status = toWikidataStatus(lookup, labels);
      if (!status.category) continue;
      wikidataFallbacks.set(result.row.scientific_name, {
        category: status.category,
        url: status.url,
        updatedAt: status.updatedAt,
      });
    }
  }

  const releaseId = `live-${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}`;
  const startedAt = new Date().toISOString();

  await client.query("BEGIN");
  await client.query(
    `INSERT INTO atlas.release
       (id, label, source, status, species_count, request_count, started_at, published_at, notes)
     VALUES ($1,$2,'iucn+snapshot','published',$3,$4,now(),now(),$5)`,
    [
      releaseId,
      `Status refresh · ${startedAt.slice(0, 16).replace("T", " ")} UTC`,
      members.rowCount,
      getRequestCount(),
      `Conservation status refreshed from the IUCN Red List API; occurrence data and images reused from ${previousId}.`,
    ],
  );
  await client.query(
    `INSERT INTO atlas.release_member
       (release_id, species_id, name_zh, name_en, scientific_name, taxon, category,
        category_source, category_source_url, category_updated_at, occurrence_count,
        country_count, trend, data_status, gbif_key, lat, lng, image_url, image_credit,
        image_license, image_source_url)
     SELECT $1, species_id, name_zh, name_en, scientific_name, taxon, category,
            category_source, category_source_url, category_updated_at, occurrence_count,
            country_count, trend, data_status, gbif_key, lat, lng, image_url, image_credit,
            image_license, image_source_url
     FROM atlas.release_member WHERE release_id=$2`,
    [releaseId, previousId],
  );

  for (const result of results) {
    const iucn = result.status?.category ? result.status : null;
    const wikidata = wikidataFallbacks.get(result.row.scientific_name) ?? null;
    if (!iucn && !wikidata) continue;
    const source = iucn ? "iucn" : "wikidata";
    const category = iucn ? iucn.category : wikidata!.category;
    const url = iucn ? iucn.url : wikidata!.url;
    const updatedAt = iucn ? iucn.updatedAt : wikidata!.updatedAt;
    await client.query(
      `UPDATE atlas.release_member SET
         category=$1, category_source=$2, category_source_url=$3, category_updated_at=$4
       WHERE release_id=$5 AND species_id=$6`,
      [
        category,
        source,
        url,
        normalizeDate(updatedAt),
        releaseId,
        result.row.species_id,
      ],
    );
  }

  await client.query(
    `INSERT INTO atlas.release_country SELECT $1, species_id, country_code, occurrences
     FROM atlas.release_country WHERE release_id=$2`,
    [releaseId, previousId],
  );
  await client.query(
    `INSERT INTO atlas.release_point SELECT $1, species_id, lat, lng
     FROM atlas.release_point WHERE release_id=$2`,
    [releaseId, previousId],
  );
  const diff = await diffReleases(client, previousId, releaseId);
  await client.query("COMMIT");

  // Keep the working catalog aligned with the refreshed release.
  await client.query(
    `UPDATE atlas.species s SET
       category = rm.category,
       category_source = rm.category_source,
       category_source_url = rm.category_source_url,
       category_updated_at = rm.category_updated_at
     FROM atlas.release_member rm
     WHERE rm.release_id=$1 AND rm.species_id=s.id`,
    [releaseId],
  );

  await client.query(
    `INSERT INTO atlas.sync_run
       (source, status, trigger, started_at, finished_at, duration_ms, species_ok,
        species_failed, request_count, release_id, stats)
     VALUES ('iucn-refresh','success','cli',now(),now(),$1,$2,0,$3,$4,$5)`,
    [
      Date.now() - new Date(startedAt).getTime(),
      matched,
      getRequestCount(),
      releaseId,
      JSON.stringify({ previous: previousId, iucn: matched, total: members.rowCount, diff }),
    ],
  );

  console.log(
    `status refresh · release=${releaseId} · iucn=${matched}/${members.rowCount} · wikidata=${wikidataFallbacks.size} · requests=${getRequestCount()} · diff=${JSON.stringify(diff)}`,
  );
} catch (error) {
  await client.query("ROLLBACK").catch(() => undefined);
  throw error;
} finally {
  await client.end();
}
