import { syncCatalog, type IucnStatus, type SpeciesSeed, type SyncOutcome, type Taxon } from "@atlas/data";
import { pool } from "./db";
import { broadcast } from "./events";
import { diffReleases, writeRelease, type DiffSummary } from "./releases";

export interface SyncResult {
  runId: number;
  releaseId: string;
  status: "success" | "partial";
  speciesOk: number;
  speciesFailed: number;
  requestCount: number;
  diff: DiffSummary | null;
  errors: SyncOutcome["errors"];
}

let running = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryCount = 0;

export function isSyncing(): boolean {
  return running;
}

function scheduleRetry(): void {
  if (retryTimer || retryCount >= 6) return;
  retryCount += 1;
  const delay = 5 * 60_000;
  console.warn(`[sync] scheduling retry ${retryCount}/6 in 5 minutes`);
  retryTimer = setTimeout(() => {
    retryTimer = null;
    if (isSyncing()) return;
    runSync("scheduled").catch((error) => console.error("[sync] retry failed:", error));
  }, delay);
}

function releaseIdFor(date: Date): string {
  const stamp = date.toISOString().replace(/[-:]/g, "").slice(0, 15);
  return `live-${stamp}`;
}

function syncIntervalMinutes(): number {
  const raw = Number(process.env.SYNC_INTERVAL_MINUTES ?? 360);
  return Number.isFinite(raw) && raw >= 0 ? raw : 360;
}

export { syncIntervalMinutes };

/**
 * Runs one live ingestion, publishes it as a release and records the diff
 * against the previous published release. Guarded so scheduled and manual
 * runs never overlap.
 */
export async function runSync(trigger: "manual" | "scheduled" | "cli" = "manual"): Promise<SyncResult> {
  if (running) throw new Error("A sync is already running");
  const active = await pool.query<{ id: number }>(
    `SELECT id FROM atlas.sync_run
     WHERE status = 'running' AND started_at > now() - interval '45 minutes'
     ORDER BY id DESC LIMIT 1`,
  );
  if (active.rowCount) {
    throw new Error(`Another sync is already running (run ${active.rows[0].id})`);
  }
  running = true;
  broadcast("sync.started", { trigger, startedAt: new Date().toISOString() });

  const startedAt = new Date();
  const client = await pool.connect();
  let runId = 0;
  try {
    const runRow = await client.query<{ id: number }>(
      `INSERT INTO atlas.sync_run (source, status, trigger)
       VALUES ('gbif+wikidata', 'running', $1) RETURNING id`,
      [trigger],
    );
    runId = runRow.rows[0].id;

    const tracked = await client.query<{
      id: string;
      gbif_key: string | null;
      scientific_name: string;
      name_en: string | null;
      name_zh: string | null;
      category_hint: string;
      taxon: string;
      origin: "curated" | "discovered";
    }>(
      `SELECT id, gbif_key, scientific_name, name_en, name_zh, category_hint, taxon, origin
       FROM atlas.tracked_species WHERE active ORDER BY origin, id`,
    );
    const catalog: SpeciesSeed[] = tracked.rows.map((row) => ({
      id: row.id,
      scientificName: row.scientific_name,
      nameEn: row.name_en || row.scientific_name,
      nameZh: row.name_zh ?? "",
      category: row.category_hint as SpeciesSeed["category"],
      taxon: row.taxon as Taxon,
      lat: 0,
      lng: 0,
      countryCode: "",
      countryName: "",
      countryNameEn: "",
      habitat: "",
      trend: "Unknown",
      threats: [],
      gbifKey: row.gbif_key ? Number(row.gbif_key) : null,
      fallbackSource: row.origin === "discovered" ? "gbif" : "curated",
      origin: row.origin,
    }));
    console.log(`[sync] catalog: ${catalog.length} tracked species`);
    // Never let an empty catalog silently fall back to the 50 curated seeds:
    // that would publish a release that "removes" every discovered species.
    if (!catalog.length) {
      throw new Error("Tracked catalog is empty; run `pnpm seed` or `pnpm discover` first");
    }

    const cachedIucn = await client.query<{
      scientific_name: string;
      category: string;
      assessment_id: string | null;
      url: string | null;
      assessed_on: string | null;
    }>(
      `SELECT scientific_name, category, assessment_id, url, assessed_on
       FROM atlas.iucn_cache WHERE fetched_at > now() - interval '30 days'`,
    );
    const iucnCache = new Map<string, IucnStatus>(
      cachedIucn.rows.map((row) => [
        row.scientific_name,
        {
          category: row.category as IucnStatus["category"],
          updatedAt: row.assessed_on,
          url: row.url,
          assessmentId: row.assessment_id,
        },
      ]),
    );

    const outcome = await syncCatalog({
      catalog,
      iucnCache: {
        get: (scientificName) => iucnCache.get(scientificName) ?? null,
        set: async (scientificName, status) => {
          await pool.query(
            `INSERT INTO atlas.iucn_cache
               (scientific_name, category, assessment_id, url, assessed_on, fetched_at)
             VALUES ($1,$2,$3,$4,$5, now())
             ON CONFLICT (scientific_name) DO UPDATE SET
               category = EXCLUDED.category,
               assessment_id = EXCLUDED.assessment_id,
               url = EXCLUDED.url,
               assessed_on = EXCLUDED.assessed_on,
               fetched_at = now()`,
            [scientificName, status.category, status.assessmentId, status.url, status.updatedAt],
          );
          iucnCache.set(scientificName, status);
        },
      },
      onProgress: (done, total, speciesId) => {
        if (done % 10 === 0 || done === total) {
          console.log(`[sync] ${done}/${total} · ${speciesId}`);
        }
      },
    });

    // Never publish a release built on a broken source: keep the previous one.
    const gbifErrors = outcome.errors.filter((error) => error.source.startsWith("gbif")).length;
    if (gbifErrors > outcome.species.length * 0.5) {
      throw new Error(
        `GBIF source unavailable (${gbifErrors} species errors); keeping the previous release`,
      );
    }
    const releaseId = releaseIdFor(startedAt);

    const previous = await client.query<{ id: string }>(
      `SELECT id FROM atlas.release
       WHERE status = 'published' AND id <> $1
       ORDER BY published_at DESC, id DESC LIMIT 1`,
      [releaseId],
    );

    await client.query("BEGIN");
    await writeRelease(
      client,
      {
        id: releaseId,
        label: `Live sync · ${startedAt.toISOString().slice(0, 16).replace("T", " ")} UTC`,
        source: "gbif+wikidata",
        status: "published",
        startedAt: startedAt.toISOString(),
        requestCount: outcome.requestCount,
        notes: `GBIF taxonomy, occurrences and sampled points; conservation status from ${
          process.env.IUCN_API_TOKEN ? "IUCN Red List API" : "Wikidata P141"
        }; Wikimedia Commons fills image gaps.`,
      },
      outcome.species,
    );
    const diff =
      previous.rows[0]?.id
        ? await diffReleases(client, previous.rows[0].id, releaseId)
        : null;
    await client.query("COMMIT");

    const failedIds = new Set(outcome.errors.map((error) => error.speciesId));
    const speciesFailed = [...failedIds].filter((id) => id !== "*").length;
    const status = speciesFailed === 0 ? "success" : "partial";
    const duration = Date.now() - startedAt.getTime();

    await client.query(
      `UPDATE atlas.sync_run SET
         status = $1, finished_at = now(), duration_ms = $2,
         species_ok = $3, species_failed = $4, request_count = $5,
         release_id = $6, stats = $7
       WHERE id = $8`,
      [
        status,
        duration,
        outcome.species.length - speciesFailed,
        speciesFailed,
        outcome.requestCount,
        releaseId,
        JSON.stringify({ diff, errors: outcome.errors.slice(0, 20) }),
        runId,
      ],
    );

    broadcast("sync.finished", { runId, releaseId, status, diff, durationMs: duration });
    retryCount = 0;
    return {
      runId,
      releaseId,
      status,
      speciesOk: outcome.species.length - speciesFailed,
      speciesFailed,
      requestCount: outcome.requestCount,
      diff,
      errors: outcome.errors,
    };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    const message = error instanceof Error ? error.message : String(error);
    if (runId) {
      await client
        .query(
          `UPDATE atlas.sync_run SET status = 'failed', finished_at = now(), error = $1 WHERE id = $2`,
          [message, runId],
        )
        .catch(() => undefined);
    }
    broadcast("sync.failed", { runId, error: message });
    if (trigger !== "cli") scheduleRetry();
    throw error;
  } finally {
    client.release();
    running = false;
  }
}

export interface SyncState {
  running: boolean;
  intervalMinutes: number;
  latest: {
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
  } | null;
}

export async function getSyncState(): Promise<SyncState> {
  const result = await pool.query(
    `SELECT id, status, trigger, release_id, started_at, finished_at, duration_ms,
            species_ok, species_failed, request_count, error
     FROM atlas.sync_run ORDER BY started_at DESC LIMIT 1`,
  );
  const row = result.rows[0];
  return {
    running,
    intervalMinutes: syncIntervalMinutes(),
    latest: row
      ? {
          id: row.id,
          status: row.status,
          trigger: row.trigger,
          releaseId: row.release_id,
          startedAt: row.started_at,
          finishedAt: row.finished_at,
          durationMs: row.duration_ms,
          speciesOk: row.species_ok,
          speciesFailed: row.species_failed,
          requestCount: row.request_count,
          error: row.error,
        }
      : null,
  };
}
