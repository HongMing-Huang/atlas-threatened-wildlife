import { Pool } from "pg";

const connectionString =
  process.env.DATABASE_URL ?? "postgresql://localhost:5432/atlas";

export const pool = new Pool({ connectionString, max: 8 });

export async function query<T extends Record<string, unknown>>(
  text: string,
  values: unknown[] = [],
) {
  const result = await pool.query<T>(text, values);
  return result.rows;
}
