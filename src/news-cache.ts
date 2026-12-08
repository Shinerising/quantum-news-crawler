import type { FeedView, NewsItem } from "./types";

export const MAX_CACHED_ITEMS = 200;

const TRACKING_PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "spm"];

export function canonicalNewsUrl(value: string): string {
  try {
    const url = new URL(value);
    url.hash = "";
    url.hostname = url.hostname.toLowerCase();
    if ((url.protocol === "https:" && url.port === "443") || (url.protocol === "http:" && url.port === "80")) {
      url.port = "";
    }
    if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
      url.pathname = url.pathname.slice(0, -1);
    }
    for (const key of TRACKING_PARAMS) url.searchParams.delete(key);
    url.searchParams.sort();
    return url.toString();
  } catch {
    return value.trim();
  }
}

export function mergeNewsItems(existing: NewsItem[], incoming: NewsItem[], seenAt: string): NewsItem[] {
  const merged = new Map<string, NewsItem>();
  for (const item of existing) {
    const key = canonicalNewsUrl(item.url);
    const prev = merged.get(key);
    merged.set(key, prev ? fillGaps(prev, item, prev.rank ?? null, prev.firstSeenAt ?? seenAt) : item);
  }

  const incomingKeys = new Set<string>();
  incoming.forEach((item, index) => {
    const key = canonicalNewsUrl(item.url);
    if (incomingKeys.has(key)) return;
    incomingKeys.add(key);
    const prev = merged.get(key);
    merged.set(key, prev ? fillGaps(prev, item, index, prev.firstSeenAt ?? seenAt) : {
      ...item,
      firstSeenAt: item.firstSeenAt ?? seenAt,
      rank: index,
    });
  });

  if (incomingKeys.size > 0) {
    for (const [key, item] of merged) {
      if (!incomingKeys.has(key)) merged.set(key, { ...item, rank: null });
    }
  }

  return capItems([...merged.values()]);
}

export function applyFeedView(items: NewsItem[], view: FeedView): NewsItem[] {
  const unique = new Map<string, NewsItem>();
  for (const item of items) {
    const key = canonicalNewsUrl(item.url);
    if (!unique.has(key)) unique.set(key, item);
  }
  const sorted = [...unique.values()].sort((left, right) => compareItems(left, right, view.sort));
  return sorted.slice(0, view.count);
}

function fillGaps(prev: NewsItem, next: NewsItem, rank: number | null, firstSeenAt: string): NewsItem {
  return {
    ...prev,
    title: next.title || prev.title,
    url: next.url || prev.url,
    summary: next.summary || prev.summary,
    thumbnail: next.thumbnail ?? prev.thumbnail,
    publishedAt: next.publishedAt ?? prev.publishedAt,
    source: next.source ?? prev.source,
    breaking: next.breaking || prev.breaking,
    firstSeenAt,
    rank,
  };
}

function capItems(items: NewsItem[]): NewsItem[] {
  return [...items]
    .sort((left, right) => itemTime(right) - itemTime(left))
    .slice(0, MAX_CACHED_ITEMS);
}

function compareItems(left: NewsItem, right: NewsItem, sort: FeedView["sort"]): number {
  if (sort === "relevance") {
    const leftRank = typeof left.rank === "number" ? left.rank : null;
    const rightRank = typeof right.rank === "number" ? right.rank : null;
    if (leftRank !== null && rightRank !== null && leftRank !== rightRank) return leftRank - rightRank;
    if (leftRank !== null && rightRank === null) return -1;
    if (leftRank === null && rightRank !== null) return 1;
    return 0;
  }
  const delta = itemTime(left) - itemTime(right);
  return sort === "newest" ? -delta : delta;
}

function itemTime(item: NewsItem): number {
  const published = item.publishedAt ? Date.parse(item.publishedAt) : Number.NaN;
  if (Number.isFinite(published)) return published;
  const seen = item.firstSeenAt ? Date.parse(item.firstSeenAt) : Number.NaN;
  return Number.isFinite(seen) ? seen : 0;
}
