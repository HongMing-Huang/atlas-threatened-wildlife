import "../src/env";
import { readFile } from "node:fs/promises";
import { Client } from "pg";

const database = process.env.PGDATABASE ?? "atlas";
const adminUrl =
  process.env.DATABASE_ADMIN_URL ?? "postgresql://localhost:5432/postgres";
const databaseUrl =
  process.env.DATABASE_URL ?? `postgresql://localhost:5432/${database}`;

const admin = new Client({ connectionString: adminUrl });
await admin.connect();
const exists = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [
  database,
]);
if (exists.rowCount === 0) {
  await admin.query(`CREATE DATABASE ${database}`);
  console.log(`created database ${database}`);
} else {
  console.log(`database ${database} already exists`);
}
await admin.end();

const client = new Client({ connectionString: databaseUrl });
await client.connect();
const schema = await readFile(new URL("../src/schema.sql", import.meta.url), "utf8");
await client.query(schema);
await client.end();
console.log(`schema applied to ${database}`);
