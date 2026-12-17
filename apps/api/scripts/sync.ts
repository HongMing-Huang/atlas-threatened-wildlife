import "../src/env";
import { pool } from "../src/db";
import { runSync } from "../src/sync-service";

try {
  const result = await runSync("cli");
  console.log(
    `sync ${result.status} · release=${result.releaseId} · species=${result.speciesOk} ok / ${result.speciesFailed} failed · requests=${result.requestCount}`,
  );
  if (result.diff) {
    console.log(
      `diff vs previous · added=${result.diff.added} removed=${result.diff.removed} categoryChanges=${result.diff.categoryChanges}`,
    );
  }
  for (const error of result.errors.slice(0, 10)) {
    console.warn(`  ! ${error.speciesId} [${error.source}] ${error.message}`);
  }
  process.exitCode = result.status === "success" ? 0 : 1;
} catch (error) {
  console.error("sync failed:", error);
  process.exitCode = 1;
} finally {
  await pool.end();
}
