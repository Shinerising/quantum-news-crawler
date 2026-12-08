import { BraveSearchError, searchBraveNews } from "./brave";
import { BRAVE_INTERVAL_MS } from "./limits";
import {
  hashFeedQuery,
  readMostRecentQuery,
  readSnapshot,
  touchRegistration,
  tryAcquireBraveSlot,
  writeSnapshot,
  type KvStore,
} from "./store";
import type { FeedQuery, FeedSnapshot } from "./types";

export interface FeedResult {
  snapshot: FeedSnapshot | null;
  fromCache: boolean;
  fetchedNow: boolean;
  stale: boolean;
  rateLimited: boolean;
  missingKey: boolean;
  nextRefreshAt: number | null;
  error: string | null;
}

export async function getOrRefreshFeed(input: {
  kv: KvStore;
  apiKey: string;
  query: FeedQuery;
  now: number;
  fetchImpl?: typeof fetch;
}): Promise<FeedResult> {
  const hash = await hashFeedQuery(input.query);
  await touchRegistration(input.kv, input.query, hash, input.now);
  const cached = await readSnapshot(input.kv, hash);
  const fetchedAtMs = cached ? Date.parse(cached.fetchedAt) : Number.NaN;
  const fresh = cached !== null && Number.isFinite(fetchedAtMs) && input.now - fetchedAtMs < BRAVE_INTERVAL_MS;

  if (fresh && cached) {
    return {
      snapshot: cached,
      fromCache: true,
      fetchedNow: false,
      stale: false,
      rateLimited: false,
      missingKey: false,
      nextRefreshAt: fetchedAtMs + BRAVE_INTERVAL_MS,
      error: null,
    };
  }

  if (!input.apiKey) {
    return {
      snapshot: cached,
      fromCache: cached !== null,
      fetchedNow: false,
      stale: cached !== null,
      rateLimited: false,
      missingKey: cached === null,
      nextRefreshAt: null,
      error: cached ? null : "未配置 BRAVE_API_KEY",
    };
  }

  const slot = await tryAcquireBraveSlot(input.kv, input.now);
  if (!slot.ok) {
    return {
      snapshot: cached,
      fromCache: cached !== null,
      fetchedNow: false,
      stale: cached !== null,
      rateLimited: true,
      missingKey: false,
      nextRefreshAt: slot.nextRefreshAt,
      error: null,
    };
  }

  try {
    const items = await searchBraveNews(input.apiKey, input.query, input.fetchImpl);
    const snapshot: FeedSnapshot = {
      params: input.query,
      fetchedAt: new Date(input.now).toISOString(),
      items,
    };
    await writeSnapshot(input.kv, hash, snapshot);
    console.log(JSON.stringify({
      message: "brave_fetch",
      hash,
      q: input.query.q,
      searchLang: input.query.searchLang,
      country: input.query.country,
      freshness: input.query.freshness,
      count: items.length,
    }));
    return {
      snapshot,
      fromCache: false,
      fetchedNow: true,
      stale: false,
      rateLimited: false,
      missingKey: false,
      nextRefreshAt: input.now + BRAVE_INTERVAL_MS,
      error: null,
    };
  } catch (error) {
    const message = error instanceof BraveSearchError
      ? error.message
      : error instanceof Error && error.name === "TimeoutError"
        ? "Brave News Search 请求超时"
        : error instanceof Error
          ? error.message
          : "Brave News Search 请求失败";
    console.error(JSON.stringify({ message: "brave_fetch_failed", hash, error: message }));
    return {
      snapshot: cached,
      fromCache: cached !== null,
      fetchedNow: false,
      stale: cached !== null,
      rateLimited: false,
      missingKey: false,
      nextRefreshAt: input.now + BRAVE_INTERVAL_MS,
      error: message,
    };
  }
}

export async function refreshScheduledFeed(input: {
  kv: KvStore;
  apiKey: string;
  fallback: FeedQuery;
  now: number;
  fetchImpl?: typeof fetch;
}): Promise<FeedResult> {
  const query = (await readMostRecentQuery(input.kv)) ?? input.fallback;
  const result = await getOrRefreshFeed({ ...input, query });
  console.log(JSON.stringify({
    message: "scheduled_refresh",
    q: query.q,
    fetchedNow: result.fetchedNow,
    fromCache: result.fromCache,
    rateLimited: result.rateLimited,
    stale: result.stale,
    count: result.snapshot?.items.length ?? 0,
    error: result.error,
  }));
  return result;
}
