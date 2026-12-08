import { claimBraveQuota, type QuotaState } from "../src/quota";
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
    BRAVE_QUOTA: createQuotaNamespace(),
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

function createQuotaNamespace(): DurableObjectNamespace {
  let state: QuotaState = { claims: [] };
  let tail = Promise.resolve();
  return {
    idFromName() {
      return "global" as unknown as DurableObjectId;
    },
    get() {
      return {
        fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
          const request = new Request(input, init);
          const body = await request.json() as { now?: unknown; seed?: unknown };
          const now = typeof body.now === "number" ? body.now : Date.now();
          const seed = typeof body.seed === "number" ? body.seed : null;
          const run = tail.then(() => {
            const result = claimBraveQuota(state, now, seed);
            state = result.state;
            return Response.json(result.decision);
          });
          tail = run.then(() => undefined, () => undefined);
          return run;
        },
      } as unknown as DurableObjectStub;
    },
  } as unknown as DurableObjectNamespace;
}

export function testContext(): ExecutionContext {
  // Routes under test do not read ctx.exports or ctx.tracing.
  return {
    waitUntil() {},
    passThroughOnException() {},
    props: {},
  } as unknown as ExecutionContext;
}
