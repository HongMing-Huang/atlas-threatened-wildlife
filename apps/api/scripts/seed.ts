import "../src/env";
import { Client } from "pg";
import { curatedAssets, seedSpecies, type SyncedSpecies } from "@atlas/data";
import { writeRelease } from "../src/releases";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://localhost:5432/atlas";

const client = new Client({ connectionString: databaseUrl });
await client.connect();

const baseline: SyncedSpecies[] = seedSpecies.map((seed) => {
  const asset = curatedAssets[seed.id];
  return {
    seed,
    gbifKey: null,
    gbifStatus: null,
    scientificName: seed.scientificName,
    nameEn: seed.nameEn,
    nameZh: seed.nameZh,
    taxon: seed.taxon,
    className: null,
    category: seed.category,
    categorySource: "curated",
    categorySourceUrl: null,
    categoryUpdatedAt: null,
    occurrenceCount: 0,
    countries: [{ code: seed.countryCode, name: seed.countryNameEn, occurrences: 0 }],
    points: [{ lat: seed.lat, lng: seed.lng }],
    lat: seed.lat,
    lng: seed.lng,
    asset: asset
      ? {
          url: asset.image,
          credit: asset.credit,
          license: asset.license,
          sourceUrl: asset.sourceUrl,
          source: "Curated iNaturalist asset",
        }
      : null,
    threats: seed.threats,
    trend: seed.trend,
    trendSource: "curated",
    warnings: [],
  };
});

try {
  await client.query("BEGIN");

  for (const seed of seedSpecies) {
    await client.query(
      `INSERT INTO atlas.tracked_species
         (id, scientific_name, name_en, name_zh, category_hint, taxon, origin, active)
       VALUES ($1,$2,$3,$4,$5,$6,'curated',true)
       ON CONFLICT (id) DO UPDATE SET
         scientific_name = EXCLUDED.scientific_name,
         name_en = EXCLUDED.name_en,
         name_zh = EXCLUDED.name_zh,
         category_hint = EXCLUDED.category_hint,
         taxon = EXCLUDED.taxon,
         active = true`,
      [seed.id, seed.scientificName, seed.nameEn, seed.nameZh, seed.category, seed.taxon],
    );
  }

  await writeRelease(
    client,
    {
      id: "curated-baseline",
      label: "Curated fallback catalog",
      source: "curated",
      status: "published",
      notes: "Seed catalog used as the comparison baseline before the first live sync.",
    },
    baseline,
  );

  const contributionCount = await client.query(
    "SELECT count(*)::int AS count FROM atlas.contribution",
  );
  if (contributionCount.rows[0].count === 0) {
    await client.query(
      `INSERT INTO atlas.contribution
        (species_id, field, current_value, proposed_value, note, source_url)
       VALUES
        ('snow-leopard', 'habitat', 'High mountain bare rock', 'High mountains and alpine meadows across Central Asia', 'Add neighbouring range description', 'https://www.iucnredlist.org/species/22732/50664030'),
        ('giant-panda', 'asset', 'Image on file', 'Add a bamboo-habitat photograph', 'CC-licensed iNaturalist image', 'https://www.inaturalist.org/taxa/41659')`,
    );
  }
  await client.query("COMMIT");
  console.log(`seeded baseline release with ${baseline.length} species`);
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  await client.end();
}
