import { describe, expect, it } from "vitest";
import { LAST_FETCH_KEY } from "../src/limits";
import { feedKey, hashFeedQuery, readMostRecentQuery, touchRegistration, writeSnapshot } from "../src/store";
import type { FeedQuery } from "../src/types";
import { createMemoryKv } from "./helpers";

const base: FeedQuery = {
  q: "quantum computing",
  searchLang: "en",
  uiLang: "en-US",
  country: "ALL",
  safesearch: "strict",
  count: 20,
  freshness: "pw",
};

describe("feed registry", () => {
  it("keeps the hash stable and remembers the latest subscription", async () => {
    const kv = createMemoryKv();
    const hash = await hashFeedQuery(base);
    expect(await hashFeedQuery({ ...base })).toBe(hash);
    expect(await hashFeedQuery({ ...base, count: 5 })).not.toBe(hash);

    await touchRegistration(kv, base, hash, 1_000);
    await touchRegistration(kv, base, hash, 2_000);
    expect((await readMostRecentQuery(kv))?.q).toBe(base.q);
    const stored = JSON.parse((await kv.get("meta:registry")) ?? "[]") as Array<{ lastRequestedAt: number }>;
    expect(stored[0]?.lastRequestedAt).toBe(1_000);
    expect(await kv.get(LAST_FETCH_KEY)).toBeNull();
  });

  it("drops the least recently requested feed past 16 subscriptions", async () => {
    const kv = createMemoryKv();
    const first = { ...base, q: "topic 0" };
    const firstHash = await hashFeedQuery(first);
    await touchRegistration(kv, first, firstHash, 0);
    await writeSnapshot(kv, firstHash, { params: first, fetchedAt: "2026-12-08T00:00:00.000Z", items: [] });

    for (let index = 1; index <= 16; index += 1) {
      const query = { ...base, q: `topic ${index}` };
      await touchRegistration(kv, query, await hashFeedQuery(query), index);
    }

    expect(await kv.get(feedKey(firstHash))).toBeNull();
    expect((await readMostRecentQuery(kv))?.q).toBe("topic 16");
  });
});
