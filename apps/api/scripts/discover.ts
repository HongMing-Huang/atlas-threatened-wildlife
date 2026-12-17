import "../src/env";
import { Client } from "pg";
import {
  discoverSpeciesKeys,
  getSpeciesByKey,
  mapLimit,
  seedSpecies,
  taxonForClass,
} from "@atlas/data";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://localhost:5432/atlas";
const perClass = Number(process.env.DISCOVER_PER_CLASS ?? 12);
const concurrency = Number(process.env.DISCOVER_CONCURRENCY ?? 4);

const CLASSES = [
  { key: 359, name: "Mammalia" },
  { key: 212, name: "Aves" },
  { key: 11592253, name: "Squamata" },
  { key: 11418114, name: "Testudines" },
  { key: 11493978, name: "Crocodylia" },
  { key: 131, name: "Amphibia" },
  { key: 121, name: "Elasmobranchii" },
];
const CATEGORIES = ["CR", "EN", "VU"];

const curatedNames = new Set(seedSpecies.map((seed) => seed.scientificName.toLowerCase()));

interface Candidate {
  category: string;
  className: string;
}

async function main(): Promise<void> {
  const candidates = new Map<number, Candidate>();

  for (const taxonClass of CLASSES) {
    for (const category of CATEGORIES) {
      const rows = await discoverSpeciesKeys(category, taxonClass.key, perClass * 3);
      let taken = 0;
      for (const row of rows) {
        if (taken >= perClass) break;
        if (candidates.has(row.key)) continue;
        candidates.set(row.key, { category, className: taxonClass.name });
        taken += 1;
      }
      console.log(`${taxonClass.name} ${category}: ${taken} candidates`);
    }
  }

  const selected = await mapLimit(
    [...candidates.entries()],
    concurrency,
    async ([key, candidate]) => {
      try {
        const detail = await getSpeciesByKey(key);
        if (detail.kingdom !== "Animalia") return null;
        if (!detail.canonicalName) return null;
        if (curatedNames.has(detail.canonicalName.toLowerCase())) return null;
        return { key, detail, candidate };
      } catch (error) {
        console.warn(`skip ${key}: ${error instanceof Error ? error.message : error}`);
        return null;
      }
    },
  );

  const rows = selected.filter((entry): entry is NonNullable<typeof entry> => Boolean(entry));
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query("BEGIN");
    for (const entry of rows) {
      const name = entry.detail.canonicalName ?? entry.detail.scientificName ?? `GBIF ${entry.key}`;
      await client.query(
        `INSERT INTO atlas.tracked_species
           (id, gbif_key, scientific_name, name_en, category_hint, taxon, origin, active)
         VALUES ($1,$2,$3,$4,$5,$6,'discovered',true)
         ON CONFLICT (gbif_key) DO UPDATE SET
           scientific_name = EXCLUDED.scientific_name,
           name_en = EXCLUDED.name_en,
           category_hint = EXCLUDED.category_hint,
           taxon = EXCLUDED.taxon,
           active = true`,
        [
          `gbif-${entry.key}`,
          entry.key,
          name,
          name,
          entry.candidate.category,
          taxonForClass(
            entry.detail.className ?? entry.candidate.className,
            entry.detail.order,
            "other",
          ),
        ],
      );
    }
    await client.query("COMMIT");
    console.log(`discovered ${rows.length} species (${candidates.size} candidates)`);
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    await client.end();
  }
}

await main();
