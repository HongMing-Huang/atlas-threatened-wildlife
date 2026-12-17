import { timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";

/**
 * Write endpoints are closed unless ATLAS_ADMIN_TOKEN is configured. The token
 * is compared in constant time; it is never shipped to the browser bundle.
 */
export const requireAdmin: MiddlewareHandler = async (c, next) => {
  const expected = process.env.ATLAS_ADMIN_TOKEN?.trim();
  if (!expected) {
    return c.json(
      {
        error:
          "Writes are disabled: set ATLAS_ADMIN_TOKEN on the API process to enable curator actions.",
      },
      503,
    );
  }
  const header = c.req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  const valid =
    token.length === expected.length &&
    timingSafeEqual(Buffer.from(token), Buffer.from(expected));
  if (!valid) return c.json({ error: "unauthorized" }, 401);
  await next();
};

export function adminConfigured(): boolean {
  return Boolean(process.env.ATLAS_ADMIN_TOKEN?.trim());
}
