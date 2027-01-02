/**
 * Shared VPS-friendly external API client for all 15 open/free bibliographic APIs.
 * - Bounded in-memory LRU cache (default 1,000 entries, 1-hour TTL) so repeat ISBN/DOI/ISSN
 *   and authority lookups respond in 0ms without wasting outbound calls or RAM.
 * - Polite User-Agent + optional POLITE_EMAIL env var for CrossRef / OpenAlex / Unpaywall fast pools.
 * - Strict AbortController timeout per request & bounded parallel worker pool (default concurrency 4).
 */

const MAX_CACHE_ENTRIES = Math.max(
  100,
  parseInt(process.env.API_CACHE_MAX_ENTRIES || '1000', 10) || 1000,
);
const MAX_CACHE_BYTES = Math.max(
  2 * 1024 * 1024,
  (parseInt(process.env.API_CACHE_MAX_MB || '40', 10) || 40) * 1024 * 1024,
);
const MAX_SINGLE_ENTRY_BYTES = 512 * 1024;
const CACHE_TTL_MS = Math.max(
  60_000,
  parseInt(process.env.API_CACHE_TTL_MS || String(60 * 60 * 1000), 10) || 60 * 60 * 1000,
);

export function getPoliteEmail() {
  return String(process.env.POLITE_EMAIL || 'catalog@marcworkbench.org').trim();
}

export function getOpenAlexApiKey() {
  return String(process.env.OPENALEX_API_KEY || '').trim();
}

/**
 * Appends polite mailto and optional free OPENALEX_API_KEY (prevents shared-IP 429 limits).
 */
export function withOpenAlexParams(url) {
  const sep = url.includes('?') ? '&' : '?';
  const parts = [];
  if (!/[?&]mailto=/i.test(url)) {
    parts.push(`mailto=${encodeURIComponent(getPoliteEmail())}`);
  }
  const key = getOpenAlexApiKey();
  if (key && !/[?&]api_key=/i.test(url)) {
    parts.push(`api_key=${encodeURIComponent(key)}`);
  }
  return parts.length > 0 ? `${url}${sep}${parts.join('&')}` : url;
}

export function getPoliteHeaders(extra = {}) {
  return {
    'User-Agent': `MARC-Workbench/2.0 (mailto:${getPoliteEmail()})`,
    ...extra,
  };
}

// Simple Map-based LRU cache with BOTH entry-count and total-byte caps (4 GB VPS safe)
const cache = new Map(); // key -> { value, bytes, expiresAt }
let cacheBytes = 0;
let cacheHits = 0;
let cacheMisses = 0;

function estimateBytes(value) {
  if (value === null || value === undefined) return 64;
  if (typeof value === 'string') return value.length * 2 + 64;
  try {
    return JSON.stringify(value).length * 2 + 64;
  } catch {
    return 1024;
  }
}

export function getCached(key) {
  const entry = cache.get(key);
  if (!entry) {
    cacheMisses += 1;
    return { hit: false, value: undefined };
  }
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    cacheBytes = Math.max(0, cacheBytes - (entry.bytes || 0));
    cacheMisses += 1;
    return { hit: false, value: undefined };
  }
  // Refresh LRU recency
  cache.delete(key);
  cache.set(key, entry);
  cacheHits += 1;
  return { hit: true, value: entry.value };
}

export function setCached(key, value, ttlMs = CACHE_TTL_MS) {
  const bytes = estimateBytes(value);
  if (bytes > MAX_SINGLE_ENTRY_BYTES) return; // Never pin huge OpenAlex payloads in RAM
  const existing = cache.get(key);
  if (existing) {
    cacheBytes = Math.max(0, cacheBytes - (existing.bytes || 0));
    cache.delete(key);
  }
  cache.set(key, { value, bytes, expiresAt: Date.now() + ttlMs });
  cacheBytes += bytes;
  while (cache.size > MAX_CACHE_ENTRIES || cacheBytes > MAX_CACHE_BYTES) {
    const oldestKey = cache.keys().next().value;
    if (oldestKey === undefined) break;
    const oldest = cache.get(oldestKey);
    cache.delete(oldestKey);
    cacheBytes = Math.max(0, cacheBytes - (oldest?.bytes || 0));
  }
}

export function clearApiCache() {
  cache.clear();
  cacheBytes = 0;
  cacheHits = 0;
  cacheMisses = 0;
}

export function getApiCacheStats() {
  return {
    entries: cache.size,
    maxEntries: MAX_CACHE_ENTRIES,
    cacheMb: Number((cacheBytes / (1024 * 1024)).toFixed(2)),
    maxCacheMb: Math.round(MAX_CACHE_BYTES / (1024 * 1024)),
    ttlMinutes: Math.round(CACHE_TTL_MS / 60_000),
    hits: cacheHits,
    misses: cacheMisses,
    politeEmailConfigured: Boolean(process.env.POLITE_EMAIL),
    openAlexApiKeyConfigured: Boolean(process.env.OPENALEX_API_KEY),
  };
}

const MAX_UPSTREAM_RESPONSE_BYTES = 4 * 1024 * 1024; // 4 MB guard for 4 GB VPS safety

async function readBoundedText(res) {
  const cl = parseInt(res.headers.get('content-length') || '0', 10);
  if (cl > MAX_UPSTREAM_RESPONSE_BYTES) {
    try {
      await res.body?.cancel();
    } catch {
      // ignore
    }
    return null;
  }
  const text = await res.text();
  if (text.length > MAX_UPSTREAM_RESPONSE_BYTES) return null;
  return text;
}

export async function cachedFetchJson(cacheKey, url, { timeoutMs = 5500, headers = {}, ttlMs } = {}) {
  const existing = getCached(cacheKey);
  if (existing.hit) return existing.value;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: getPoliteHeaders({ Accept: 'application/json', ...headers }),
    });
    if (!res.ok) {
      // Cache definitive 404 misses briefly (5 min) so repeated lookups don't re-hit upstream
      if (res.status === 404) setCached(cacheKey, null, 5 * 60 * 1000);
      return null;
    }
    const rawText = await readBoundedText(res);
    if (!rawText) return null;
    const data = JSON.parse(rawText);
    setCached(cacheKey, data, ttlMs);
    return data;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function cachedFetchText(cacheKey, url, { timeoutMs = 6000, headers = {}, ttlMs } = {}) {
  const existing = getCached(cacheKey);
  if (existing.hit) return existing.value;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: getPoliteHeaders(headers),
    });
    if (!res.ok) {
      if (res.status === 404) setCached(cacheKey, null, 5 * 60 * 1000);
      return null;
    }
    const text = await readBoundedText(res);
    if (text === null) return null;
    setCached(cacheKey, text, ttlMs);
    return text;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Runs an async worker function over an array with bounded concurrency (default 4).
 */
export async function runBoundedPool(items, concurrency, workerFn) {
  const results = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await workerFn(items[idx], idx);
    }
  }

  const limit = Math.min(Math.max(1, concurrency), Math.max(1, items.length));
  await Promise.all(Array.from({ length: limit }, () => worker()));
  return results;
}
