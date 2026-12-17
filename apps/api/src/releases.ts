import type { PoolClient } from "pg";
import { CATEGORY_LABEL, type SyncedSpecies } from "@atlas/data";

type Queryable = Pick<PoolClient, "query">;

export interface ReleaseInput {
  id: string;
  label: string;
  source: string;
  status?: "draft" | "published" | "withdrawn";
  notes?: string;
  startedAt?: string | null;
  requestCount?: number;
}

export interface ReleaseSummary {
  id: string;
  label: string;
  source: string;
  status: string;
  speciesCount: number;
  publishedAt: string;
  requestCount: number;
}

async function upsertCountry(
  client: Queryable,
  code: string,
  nameZh: string,
  nameEn: string,
): Promise<void> {
  await client.query(
    `INSERT INTO atlas.country (code, name_zh, name_en)
     VALUES ($1, $2, $3)
     ON CONFLICT (code) DO UPDATE SET
       name_en = COALESCE(EXCLUDED.name_en, atlas.country.name_en)`,
    [code, nameZh, nameEn],
  );
}

/**
 * Persists one immutable catalog snapshot. Species-level rows are updated to
 * the latest known values, while release_member keeps the historical values
 * that comparisons and share links resolve against.
 */
export async function writeRelease(
  client: Queryable,
  input: ReleaseInput,
  species: SyncedSpecies[],
): Promise<void> {
  await client.query(
    `INSERT INTO atlas.release
       (id, label, source, status, species_count, request_count, started_at, published_at, notes)
     VALUES ($1,$2,$3,$4,$5,$6,$7, now(), $8)
     ON CONFLICT (id) DO UPDATE SET
       label = EXCLUDED.label,
       source = EXCLUDED.source,
       status = EXCLUDED.status,
       species_count = EXCLUDED.species_count,
       request_count = EXCLUDED.request_count,
       started_at = EXCLUDED.started_at,
       notes = EXCLUDED.notes`,
    [
      input.id,
      input.label,
      input.source,
      input.status ?? "published",
      species.length,
      input.requestCount ?? 0,
      input.startedAt ?? null,
      input.notes ?? null,
    ],
  );

  for (const [index, item] of species.entries()) {
    const seed = item.seed;
    for (const country of item.countries) {
      await upsertCountry(client, country.code, country.name, country.name);
    }
    const primary =
      item.countries[0] ?? {
        code: seed.countryCode,
        name: seed.countryNameEn || seed.countryName || "Unknown",
      };
    const countryCode = primary.code || "ZZZ";
    const countryNameEn = primary.name || "Unknown";
    const countryNameZh = seed.countryName || countryNameEn;
    await upsertCountry(client, countryCode, countryNameZh, countryNameEn);

    await client.query(
      `INSERT INTO atlas.species
         (id, name_zh, name_en, scientific_name, category, taxon, country_code, lat, lng,
          habitat, trend, sort_order, data_status, gbif_key, gbif_status, class_name,
          category_source, category_source_url, category_updated_at, occurrence_count,
          trend_source, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21, now())
       ON CONFLICT (id) DO UPDATE SET
         name_zh = EXCLUDED.name_zh,
         name_en = EXCLUDED.name_en,
         scientific_name = EXCLUDED.scientific_name,
         category = EXCLUDED.category,
         taxon = EXCLUDED.taxon,
         country_code = EXCLUDED.country_code,
         lat = EXCLUDED.lat,
         lng = EXCLUDED.lng,
         habitat = EXCLUDED.habitat,
         trend = EXCLUDED.trend,
         sort_order = EXCLUDED.sort_order,
         data_status = EXCLUDED.data_status,
         gbif_key = EXCLUDED.gbif_key,
         gbif_status = EXCLUDED.gbif_status,
         class_name = EXCLUDED.class_name,
         category_source = EXCLUDED.category_source,
         category_source_url = EXCLUDED.category_source_url,
         category_updated_at = EXCLUDED.category_updated_at,
         occurrence_count = EXCLUDED.occurrence_count,
         trend_source = EXCLUDED.trend_source,
         updated_at = now()`,
      [
        item.seed.id,
        item.nameZh,
        item.nameEn,
        item.scientificName,
        item.category,
        item.taxon,
        countryCode,
        item.lat,
        item.lng,
        seed.habitat || "Habitat summary pending",
        item.trend || "Unknown",
        index,
        item.categorySource === "curated" ? "curated" : "live",
        item.gbifKey,
        item.gbifStatus,
        item.className,
        item.categorySource,
        item.categorySourceUrl,
        item.categoryUpdatedAt,
        item.occurrenceCount,
        item.trendSource,
      ],
    );

    await client.query("DELETE FROM atlas.threat WHERE species_id = $1", [item.seed.id]);
    for (const [position, threat] of item.threats.entries()) {
      await client.query(
        `INSERT INTO atlas.threat (species_id, label, position, source)
         VALUES ($1,$2,$3,'curated')
         ON CONFLICT (species_id, label) DO NOTHING`,
        [item.seed.id, threat, position],
      );
    }

    if (item.asset) {
      await client.query(
        `INSERT INTO atlas.asset (species_id, image_path, credit, license, source_url, source, fetched_at)
         VALUES ($1,$2,$3,$4,$5,$6, now())
         ON CONFLICT (species_id) DO UPDATE SET
           image_path = EXCLUDED.image_path,
           credit = EXCLUDED.credit,
           license = EXCLUDED.license,
           source_url = EXCLUDED.source_url,
           source = EXCLUDED.source,
           fetched_at = now()`,
        [
          item.seed.id,
          item.asset.url,
          item.asset.credit,
          item.asset.license,
          item.asset.sourceUrl,
          item.asset.source,
        ],
      );
    }

    await client.query(
      `INSERT INTO atlas.release_member
         (release_id, species_id, name_zh, name_en, scientific_name, taxon, category,
          category_source, category_source_url, category_updated_at, occurrence_count,
          country_count, trend, data_status, gbif_key, lat, lng,
          image_url, image_credit, image_license, image_source_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
       ON CONFLICT (release_id, species_id) DO UPDATE SET
         category = EXCLUDED.category,
         occurrence_count = EXCLUDED.occurrence_count,
         country_count = EXCLUDED.country_count,
         image_url = EXCLUDED.image_url`,
      [
        input.id,
        item.seed.id,
        item.nameZh,
        item.nameEn,
        item.scientificName,
        item.taxon,
        item.category,
        item.categorySource,
        item.categorySourceUrl,
        item.categoryUpdatedAt,
        item.occurrenceCount,
        item.countries.length,
        item.trend,
        item.categorySource === "curated" ? "curated" : "live",
        item.gbifKey,
        item.lat,
        item.lng,
        item.asset?.url ?? null,
        item.asset?.credit ?? null,
        item.asset?.license ?? null,
        item.asset?.sourceUrl ?? null,
      ],
    );

    await client.query("DELETE FROM atlas.release_country WHERE release_id = $1 AND species_id = $2", [
      input.id,
      item.seed.id,
    ]);
    for (const country of item.countries) {
      await client.query(
        `INSERT INTO atlas.release_country (release_id, species_id, country_code, occurrences)
         VALUES ($1,$2,$3,$4)
         ON CONFLICT DO NOTHING`,
        [input.id, item.seed.id, country.code, country.occurrences],
      );
    }

    await client.query("DELETE FROM atlas.release_point WHERE release_id = $1 AND species_id = $2", [
      input.id,
      item.seed.id,
    ]);
    if (item.points.length) {
      await client.query(
        `INSERT INTO atlas.release_point (release_id, species_id, lat, lng)
         SELECT $1, $2, lat, lng
         FROM unnest($3::float8[], $4::float8[]) AS point(lat, lng)
         ON CONFLICT DO NOTHING`,
        [
          input.id,
          item.seed.id,
          item.points.map((point) => point.lat),
          item.points.map((point) => point.lng),
        ],
      );
    }
  }
}

interface MemberRow {
  species_id: string;
  category: string;
  category_source: string;
  category_source_url: string | null;
  occurrence_count: number;
}

export interface DiffSummary {
  added: number;
  removed: number;
  categoryChanges: number;
}

/**
 * Compares two releases and records attributable change items. Only category
 * changes and catalog additions/removals become rows; occurrence-count drift
 * stays in release_member so the change feed does not turn into noise.
 */
export async function diffReleases(
  client: Queryable,
  fromRelease: string,
  toRelease: string,
): Promise<DiffSummary> {
  const from = await client.query<MemberRow>(
    `SELECT species_id, category, category_source, category_source_url, occurrence_count
     FROM atlas.release_member WHERE release_id = $1`,
    [fromRelease],
  );
  const to = await client.query<MemberRow>(
    `SELECT species_id, category, category_source, category_source_url, occurrence_count
     FROM atlas.release_member WHERE release_id = $1`,
    [toRelease],
  );
  const before = new Map(from.rows.map((row) => [row.species_id, row]));
  const after = new Map(to.rows.map((row) => [row.species_id, row]));
  const summary: DiffSummary = { added: 0, removed: 0, categoryChanges: 0 };

  for (const [speciesId, row] of after) {
    const previous = before.get(speciesId);
    if (!previous) {
      await client.query(
        `INSERT INTO atlas.change_item
           (from_release, to_release, species_id, kind, reason, old_category, new_category, old_occurrence, new_occurrence)
         VALUES ($1,$2,$3,'added','first_appearance',NULL,$4,NULL,$5)
         ON CONFLICT DO NOTHING`,
        [fromRelease, toRelease, speciesId, row.category, row.occurrence_count],
      );
      summary.added += 1;
      continue;
    }
    if (previous.category === row.category) continue;

    const reason =
      previous.category_source === "curated" && row.category_source !== "curated"
        ? "source_upgrade"
        : previous.category_source !== row.category_source
          ? "source_change"
          : "reassessment";
    const evidenceId = `ev-${toRelease}-${speciesId}`;
    await client.query(
      `INSERT INTO atlas.evidence (id, source, url, locator, excerpt, license)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (id) DO UPDATE SET
         source = EXCLUDED.source, url = EXCLUDED.url, excerpt = EXCLUDED.excerpt`,
      [
        evidenceId,
        row.category_source,
        row.category_source_url,
        "Conservation status",
        `${CATEGORY_LABEL[row.category as keyof typeof CATEGORY_LABEL] ?? row.category} (${row.category})`,
        row.category_source === "wikidata" ? "CC0" : "Source terms apply",
      ],
    );
    await client.query(
      `INSERT INTO atlas.change_item
         (from_release, to_release, species_id, kind, reason, old_category, new_category,
          old_occurrence, new_occurrence, evidence_id)
       VALUES ($1,$2,$3,'category_change',$4,$5,$6,$7,$8,$9)
       ON CONFLICT DO NOTHING`,
      [
        fromRelease,
        toRelease,
        speciesId,
        reason,
        previous.category,
        row.category,
        previous.occurrence_count,
        row.occurrence_count,
        evidenceId,
      ],
    );
    summary.categoryChanges += 1;
  }

  for (const speciesId of before.keys()) {
    if (after.has(speciesId)) continue;
    await client.query(
      `INSERT INTO atlas.change_item
         (from_release, to_release, species_id, kind, reason, old_category, new_category, old_occurrence, new_occurrence)
       VALUES ($1,$2,$3,'removed','catalog_removal',$4,NULL,$5,NULL)
       ON CONFLICT DO NOTHING`,
      [fromRelease, toRelease, speciesId, before.get(speciesId)?.category ?? null, before.get(speciesId)?.occurrence_count ?? null],
    );
    summary.removed += 1;
  }

  return summary;
}
