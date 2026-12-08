import type { KvStore } from "../src/store";

export function createMemoryKv(): KvStore {
  const values = new Map<string, string>();
  return {
    async get(key) {
      return values.get(key) ?? null;
    },
    async put(key, value) {
      values.set(key, value);
    },
    async delete(key) {
      values.delete(key);
    },
  };
}

export function testBindings(kv: KvStore, apiKey = "test-key"): CloudflareBindings {
  return {
    NEWS_CACHE: kv as unknown as KVNamespace,
    BRAVE_API_KEY: apiKey,
    DEFAULT_QUERY: "quantum computing",
    DEFAULT_SEARCH_LANG: "en",
    DEFAULT_UI_LANG: "en-US",
    DEFAULT_COUNTRY: "ALL",
    DEFAULT_FRESHNESS: "pw",
    DEFAULT_COUNT: "20",
    DEFAULT_SAFESEARCH: "strict",
  } as unknown as CloudflareBindings;
}

export function testContext(): ExecutionContext {
  // Routes under test do not read ctx.exports or ctx.tracing.
  return {
    waitUntil() {},
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext;
}
