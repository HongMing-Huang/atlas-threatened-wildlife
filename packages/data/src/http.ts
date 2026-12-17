export class HttpError extends Error {
  status: number;
  url: string;

  constructor(status: number, url: string, message?: string) {
    super(message ?? `HTTP ${status} for ${url}`);
    this.status = status;
    this.url = url;
  }
}

const DEFAULT_HEADERS = {
  "User-Agent": "AtlasThreatenedWildlife/0.2 (open-data prototype; +https://example.org/atlas)",
  Accept: "application/json",
};

export interface FetchOptions {
  retries?: number;
  timeoutMs?: number;
  headers?: Record<string, string>;
  onRequest?: () => void;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let lastRequestAt = 0;

async function throttle(): Promise<void> {
  const interval = Number(process.env.SOURCE_MIN_INTERVAL_MS ?? 80);
  if (!Number.isFinite(interval) || interval <= 0) return;
  const now = Date.now();
  const waitMs = Math.max(0, lastRequestAt + interval - now);
  lastRequestAt = now + waitMs;
  if (waitMs > 0) await sleep(waitMs);
}

let requests = 0;

export function getRequestCount(): number {
  return requests;
}

export function resetRequestCount(): void {
  requests = 0;
}

/**
 * Small JSON client with timeout, retry and 429/5xx backoff. Every source call
 * goes through here so request counts and rate limiting stay observable.
 */
export async function fetchJson<T>(url: string, options: FetchOptions = {}): Promise<T> {
  const { retries = 3, timeoutMs = 20_000, headers = {}, onRequest } = options;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    await throttle();
    requests += 1;
    onRequest?.();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, {
        headers: { ...DEFAULT_HEADERS, ...headers },
        signal: controller.signal,
      });
      if (response.status === 429 || response.status >= 500) {
        if (attempt === retries) throw new HttpError(response.status, url);
        await sleep(600 * 2 ** attempt + Math.random() * 250);
        continue;
      }
      if (!response.ok) throw new HttpError(response.status, url);
      return (await response.json()) as T;
    } catch (error) {
      if (attempt === retries) throw error;
      if (error instanceof HttpError && error.status < 500 && error.status !== 429) throw error;
      await sleep(400 * 2 ** attempt + Math.random() * 200);
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`unreachable: ${url}`);
}

export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function run(): Promise<void> {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await worker(items[index], index);
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

export const wait = sleep;
