import { describe, expect, it } from "vitest";
import { getOrRefreshFeed, refreshScheduledFeed } from "../src/feed-service";
import { BRAVE_INTERVAL_MS, LAST_FETCH_KEY } from "../src/limits";
import { createMemorySlot } from "../src/quota";
import type { KvStore } from "../src/store";
import type { FeedQuery } from "../src/types";
import { createMemoryKv } from "./helpers";

const query: FeedQuery = {
  q: "quantum computing",
  searchLang: "en",
  uiLang: "en-US",
  country: "ALL",
  safesearch: "strict",
  count: 20,
  freshness: "pw",
};

const other: FeedQuery = { ...query, q: "photonics" };
const now = 1_700_000_000_000;

function jsonResponse(): Response {
  return new Response(JSON.stringify({
    results: [
      {
        title: "Quantum leap",
        url: "https://news.example/story",
        description: "A summary",
        page_age: "2026-12-07T00:00:00Z",
        thumbnail: { src: "https://img.example/t.jpg" },
        meta_url: { hostname: "news.example" },
      },
    ],
  }));
}

describe("getOrRefreshFeed", () => {
  it("calls Brave once per 12 hours and serves the cached feed after that", async () => {
    const kv = createMemoryKv();
    const slot = createMemorySlot();
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return jsonResponse();
    };

    const first = await getOrRefreshFeed({ kv, slot, apiKey: "key", query, now, fetchImpl });
    const second = await getOrRefreshFeed({ kv, slot, apiKey: "key", query, now: now + 60_000, fetchImpl });
    const blocked = await getOrRefreshFeed({ kv, slot, apiKey: "key", query: other, now: now + 120_000, fetchImpl });
    const refreshed = await getOrRefreshFeed({
      kv,
      slot,
      apiKey: "key",
      query,
      now: now + BRAVE_INTERVAL_MS,
      fetchImpl,
    });

    expect(calls).toBe(2);
    expect(first.fetchedNow).toBe(true);
    expect(first.snapshot?.items[0]?.title).toBe("Quantum leap");
    expect(first.snapshot?.items[0]?.thumbnail).toBe("https://img.example/t.jpg");
    expect(second.fromCache).toBe(true);
    expect(second.fetchedNow).toBe(false);
    expect(blocked.rateLimited).toBe(true);
    expect(blocked.snapshot).toBeNull();
    expect(refreshed.fetchedNow).toBe(true);
  });

  it("keeps the slot after an upstream failure and does not retry inside the window", async () => {
    const kv = createMemoryKv();
    const slot = createMemorySlot();
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return new Response(JSON.stringify({ error: { code: "RATE_LIMITED" } }), { status: 429 });
    };

    const failed = await getOrRefreshFeed({ kv, slot, apiKey: "key", query, now, fetchImpl });
    const retry = await getOrRefreshFeed({ kv, slot, apiKey: "key", query, now: now + 1_000, fetchImpl });

    expect(calls).toBe(1);
    expect(failed.error).toContain("RATE_LIMITED");
    expect(failed.snapshot).toBeNull();
    expect(retry.rateLimited).toBe(true);
    expect(await kv.get(LAST_FETCH_KEY)).toBe(String(now));
  });

  it("does not call Brave when the API key is missing", async () => {
    const kv = createMemoryKv();
    let calls = 0;
    const result = await getOrRefreshFeed({
      kv,
      slot: createMemorySlot(),
      apiKey: "",
      query,
      now,
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse();
      },
    });
    expect(result.missingKey).toBe(true);
    expect(calls).toBe(0);
    expect(await kv.get(LAST_FETCH_KEY)).toBeNull();
  });

  it("refreshes the most recently requested subscription from cron", async () => {
    const kv = createMemoryKv();
    const slot = createMemorySlot();
    const seen: string[] = [];
    await getOrRefreshFeed({
      kv,
      slot,
      apiKey: "key",
      query,
      now,
      fetchImpl: async () => jsonResponse(),
    });
    await getOrRefreshFeed({
      kv,
      slot,
      apiKey: "key",
      query: other,
      now: now + 1_000,
      fetchImpl: async () => jsonResponse(),
    });

    const scheduled = await refreshScheduledFeed({
      kv,
      slot,
      apiKey: "key",
      fallback: query,
      now: now + BRAVE_INTERVAL_MS,
      fetchImpl: async (input) => {
        seen.push(new URL(String(input)).searchParams.get("q") ?? "");
        return jsonResponse();
      },
    });

    expect(seen).toEqual(["quantum computing"]);
    expect(scheduled.fetchedNow).toBe(true);
    expect(scheduled.snapshot?.params.q).toBe("quantum computing");
  });

  it("merges a later Brave page into the existing snapshot", async () => {
    const kv = createMemoryKv();
    const slot = createMemorySlot();
    const pages = [
      [{ title: "Same", url: "https://news.example/same?utm_source=a", description: "first", page_age: "2026-12-02T00:00:00Z" }],
      [
        { title: "Same updated", url: "https://news.example/same/", description: "second", page_age: "2026-12-03T00:00:00Z" },
        { title: "New", url: "https://news.example/new", description: "new", page_age: "2026-12-04T00:00:00Z" },
      ],
    ];
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      const results = pages[calls] ?? [];
      calls += 1;
      return new Response(JSON.stringify({ results }));
    };

    const first = await getOrRefreshFeed({ kv, slot, apiKey: "key", query, now, fetchImpl });
    const second = await getOrRefreshFeed({
      kv,
      slot,
      apiKey: "key",
      query,
      now: now + BRAVE_INTERVAL_MS,
      fetchImpl,
    });

    expect(calls).toBe(2);
    expect(second.snapshot?.items.map((entry) => entry.title)).toEqual(["New", "Same updated"]);
    const same = second.snapshot?.items.find((entry) => entry.title === "Same updated");
    expect(same?.firstSeenAt).toBe(first.snapshot?.items[0]?.firstSeenAt);
    expect(same?.summary).toBe("second");
    expect(second.fromCache).toBe(false);
    expect(second.fetchedNow).toBe(true);
  });

  it("returns the written snapshot when a later KV read would miss", async () => {
    const kv = createMemoryKv();
    let feedReads = 0;
    const kvWithStaleRead: KvStore = {
      async get(key) {
        if (key.startsWith("feed:")) {
          feedReads += 1;
          if (feedReads > 1) return null;
        }
        return kv.get(key);
      },
      put: (key, value) => kv.put(key, value),
      delete: (key) => kv.delete(key),
    };
    let calls = 0;
    const fetchImpl: typeof fetch = async () => {
      calls += 1;
      return jsonResponse();
    };

    const slot = createMemorySlot();
    const written = await getOrRefreshFeed({ kv: kvWithStaleRead, slot, apiKey: "key", query, now, fetchImpl });
    const persisted = await getOrRefreshFeed({ kv, slot, apiKey: "key", query, now: now + 1_000, fetchImpl });

    expect(written.error).toBeNull();
    expect(written.fetchedNow).toBe(true);
    expect(written.snapshot?.items[0]?.title).toBe("Quantum leap");
    expect(persisted.fromCache).toBe(true);
    expect(persisted.snapshot?.items[0]?.title).toBe("Quantum leap");
    expect(calls).toBe(1);
  });
});
