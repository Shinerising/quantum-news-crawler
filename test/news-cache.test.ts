import { describe, expect, it } from "vitest";
import { applyFeedView, canonicalNewsUrl, MAX_CACHED_ITEMS, mergeNewsItems } from "../src/news-cache";
import type { NewsItem } from "../src/types";

function item(partial: Partial<NewsItem> & Pick<NewsItem, "title" | "url">): NewsItem {
  return {
    summary: partial.title,
    thumbnail: null,
    publishedAt: null,
    source: null,
    breaking: false,
    ...partial,
  };
}

describe("news cache", () => {
  it("canonicalizes tracking parameters, ports, and trailing slashes", () => {
    expect(canonicalNewsUrl("https://News.Example:443/story/?utm_source=rss&b=2&a=1#top")).toBe(
      "https://news.example/story?a=1&b=2",
    );
  });

  it("keeps older stories, updates duplicates, and records first-seen time", () => {
    const seenAt = "2026-12-08T00:00:00.000Z";
    const merged = mergeNewsItems(
      [
        item({ title: "Old", url: "https://news.example/old", publishedAt: "2026-12-01T00:00:00Z", firstSeenAt: seenAt }),
        item({ title: "Same", url: "https://news.example/same?utm_source=a", publishedAt: "2026-12-02T00:00:00Z", firstSeenAt: seenAt }),
      ],
      [
        item({ title: "Same updated", url: "https://news.example/same/", publishedAt: "2026-12-03T00:00:00Z" }),
        item({ title: "New", url: "https://news.example/new", publishedAt: "2026-12-04T00:00:00Z" }),
      ],
      "2026-12-09T00:00:00.000Z",
    );

    expect(merged.map((entry) => entry.title)).toEqual(["New", "Same updated", "Old"]);
    const same = merged.find((entry) => entry.title === "Same updated");
    const kept = merged.find((entry) => entry.title === "Old");
    const added = merged.find((entry) => entry.title === "New");
    expect(same?.url).toBe("https://news.example/same/");
    expect(same?.firstSeenAt).toBe(seenAt);
    expect(same?.rank).toBe(0);
    expect(kept?.rank).toBeNull();
    expect(added?.firstSeenAt).toBe("2026-12-09T00:00:00.000Z");
  });

  it("deletes the oldest entries when the cache exceeds the limit", () => {
    const existing = Array.from({ length: MAX_CACHED_ITEMS }, (_, index) => item({
      title: String(index),
      url: `https://news.example/${index}`,
      publishedAt: new Date(Date.UTC(2026, 0, 1) + index * 86_400_000).toISOString(),
    }));
    const merged = mergeNewsItems(existing, [
      item({ title: "fresh", url: "https://news.example/fresh", publishedAt: "2026-12-08T00:00:00Z" }),
    ], "2026-12-08T00:00:00.000Z");

    expect(merged).toHaveLength(MAX_CACHED_ITEMS);
    expect(merged[0]?.url).toBe("https://news.example/fresh");
    expect(merged.some((entry) => entry.url.endsWith("/0"))).toBe(false);

    const crowded = mergeNewsItems(existing, [
      item({ title: "ancient", url: "https://news.example/ancient", publishedAt: "2020-01-01T00:00:00Z" }),
    ], "2026-12-08T00:00:00.000Z");
    expect(crowded).toHaveLength(MAX_CACHED_ITEMS);
    expect(crowded.some((entry) => entry.url.endsWith("/ancient"))).toBe(false);
  });

  it("preserves stored order for relevance and slices other sorts", () => {
    const items = [
      item({ title: "later", url: "https://news.example/later", publishedAt: "2026-12-08T00:00:00Z" }),
      item({ title: "earlier", url: "https://news.example/earlier", publishedAt: "2026-12-01T00:00:00Z" }),
    ];
    expect(applyFeedView(items, { sort: "relevance", count: 20 }).map((entry) => entry.title)).toEqual(["later", "earlier"]);
    expect(applyFeedView(items, { sort: "newest", count: 1 }).map((entry) => entry.title)).toEqual(["later"]);
    expect(applyFeedView(items, { sort: "oldest", count: 1 }).map((entry) => entry.title)).toEqual(["earlier"]);
  });
});
