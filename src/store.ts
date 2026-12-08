import { LAST_FETCH_KEY, readTimestamp, slotStatus } from "./limits";
import type { FeedQuery, FeedSnapshot } from "./types";

export interface KvStore {
  get(key: string): Promise<string | null>;
  put(key: string, value: string): Promise<void>;
  delete(key: string): Promise<void>;
}

export function kvFromBinding(namespace: KVNamespace): KvStore {
  return {
    get: (key) => namespace.get(key),
    put: (key, value) => namespace.put(key, value),
    delete: (key) => namespace.delete(key),
  };
}

const REGISTRY_KEY = "meta:registry";
const REGISTRY_TOUCH_INTERVAL_MS = 60 * 60 * 1000;
const MAX_REGISTRATIONS = 16;

interface Registration {
  hash: string;
  params: FeedQuery;
  lastRequestedAt: number;
}

export async function hashFeedQuery(query: FeedQuery): Promise<string> {
  const canonical = JSON.stringify([
    query.q,
    query.searchLang,
    query.uiLang,
    query.country,
    query.safesearch,
    query.count,
    query.freshness,
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function feedKey(hash: string): string {
  return `feed:${hash}`;
}

export async function readSnapshot(kv: KvStore, hash: string): Promise<FeedSnapshot | null> {
  const raw = await kv.get(feedKey(hash));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as FeedSnapshot;
    if (!parsed || !Array.isArray(parsed.items) || typeof parsed.fetchedAt !== "string" || !parsed.params) {
      return null;
    }
    return parsed;
  } catch (error) {
    console.error(JSON.stringify({
      message: "snapshot_parse_failed",
      hash,
      error: error instanceof Error ? error.message : String(error),
    }));
    return null;
  }
}

export async function writeSnapshot(kv: KvStore, hash: string, snapshot: FeedSnapshot): Promise<void> {
  await kv.put(feedKey(hash), JSON.stringify(snapshot));
}

export async function readLastFetch(kv: KvStore): Promise<number | null> {
  return readTimestamp(await kv.get(LAST_FETCH_KEY));
}

/**
 * Claims the single Brave slot for this worker. KV has no compare-and-swap,
 * so two overlapping refreshes can both pass; cache hits never reach this path.
 * The timestamp is written before the network call so a failed request still
 * consumes the 12-hour window and cannot retry in a loop.
 */
export async function tryAcquireBraveSlot(
  kv: KvStore,
  now: number,
): Promise<{ ok: true } | { ok: false; nextRefreshAt: number }> {
  const status = slotStatus(await readLastFetch(kv), now);
  if (!status.allowed && status.nextRefreshAt !== null) {
    return { ok: false, nextRefreshAt: status.nextRefreshAt };
  }
  await kv.put(LAST_FETCH_KEY, String(now));
  return { ok: true };
}

export async function touchRegistration(
  kv: KvStore,
  query: FeedQuery,
  hash: string,
  now: number,
): Promise<void> {
  const list = await readRegistry(kv);
  const current = list[0];
  if (
    current?.hash === hash &&
    now - current.lastRequestedAt < REGISTRY_TOUCH_INTERVAL_MS &&
    sameQuery(current.params, query)
  ) {
    return;
  }

  const next = list.filter((item) => item.hash !== hash);
  next.unshift({ hash, params: query, lastRequestedAt: now });
  const kept = next.slice(0, MAX_REGISTRATIONS);
  const dropped = next.slice(MAX_REGISTRATIONS);
  await kv.put(REGISTRY_KEY, JSON.stringify(kept));
  await Promise.all(dropped.map((item) => kv.delete(feedKey(item.hash))));
}

export async function readMostRecentQuery(kv: KvStore): Promise<FeedQuery | null> {
  const list = await readRegistry(kv);
  return list[0]?.params ?? null;
}

async function readRegistry(kv: KvStore): Promise<Registration[]> {
  const raw = await kv.get(REGISTRY_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as Registration[];
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item) => item && typeof item.hash === "string" && item.params);
  } catch (error) {
    console.error(JSON.stringify({
      message: "registry_parse_failed",
      error: error instanceof Error ? error.message : String(error),
    }));
    return [];
  }
}

function sameQuery(left: FeedQuery, right: FeedQuery): boolean {
  return (
    left.q === right.q &&
    left.searchLang === right.searchLang &&
    left.uiLang === right.uiLang &&
    left.country === right.country &&
    left.safesearch === right.safesearch &&
    left.count === right.count &&
    left.freshness === right.freshness
  );
}
