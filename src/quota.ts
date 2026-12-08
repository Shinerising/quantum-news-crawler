import { BRAVE_INTERVAL_MS } from "./limits";
import { readLastFetch, type KvStore } from "./store";

export const BRAVE_DAILY_LIMIT = 2;
export const BRAVE_DAILY_WINDOW_MS = 24 * 60 * 60 * 1000;

const QUOTA_KEY = "quota";

export interface QuotaState {
  claims: number[];
}

export type SlotDecision =
  | { ok: true }
  | { ok: false; nextRefreshAt: number };

export interface BraveSlot {
  claim(now: number): Promise<SlotDecision>;
}

export function claimBraveQuota(
  state: QuotaState,
  now: number,
  seed: number | null = null,
): { state: QuotaState; decision: SlotDecision } {
  const seeded = state.claims.length === 0 && seed !== null && Number.isFinite(seed) && seed >= 0 && seed <= now
    ? [seed]
    : [];
  const claims = normalizeClaims([...seeded, ...state.claims], now);
  const last = claims.at(-1) ?? null;
  if (last !== null && now < last + BRAVE_INTERVAL_MS) {
    return { state: { claims }, decision: { ok: false, nextRefreshAt: last + BRAVE_INTERVAL_MS } };
  }

  const windowStart = now - BRAVE_DAILY_WINDOW_MS;
  const recent = claims.filter((claim) => claim > windowStart && claim <= now);
  if (recent.length >= BRAVE_DAILY_LIMIT) {
    const oldest = recent[0] ?? now;
    const byWindow = oldest + BRAVE_DAILY_WINDOW_MS;
    const byInterval = (last ?? now) + BRAVE_INTERVAL_MS;
    return {
      state: { claims },
      decision: { ok: false, nextRefreshAt: Math.max(byWindow, byInterval) },
    };
  }

  return {
    state: { claims: normalizeClaims([...claims, now], now) },
    decision: { ok: true },
  };
}

export function createMemorySlot(): BraveSlot {
  let state: QuotaState = { claims: [] };
  let tail = Promise.resolve();
  return {
    claim(now) {
      const run = tail.then(() => {
        const result = claimBraveQuota(state, now);
        state = result.state;
        return result.decision;
      });
      tail = run.then(() => undefined, () => undefined);
      return run;
    },
  };
}

export async function claimFromBinding(
  namespace: CloudflareBindings["BRAVE_QUOTA"],
  kv: KvStore,
  now: number,
): Promise<SlotDecision> {
  try {
    const seed = await readLastFetch(kv);
    const stub = namespace.get(namespace.idFromName("global"));
    const response = await stub.fetch("https://brave-quota/claim", {
      method: "POST",
      body: JSON.stringify({ now, seed }),
    });
    if (!response.ok) return { ok: false, nextRefreshAt: now + 60_000 };
    const body = await response.json() as { ok?: unknown; nextRefreshAt?: unknown };
    if (body.ok === true) return { ok: true };
    if (body.ok === false && typeof body.nextRefreshAt === "number" && Number.isFinite(body.nextRefreshAt)) {
      return { ok: false, nextRefreshAt: body.nextRefreshAt };
    }
    return { ok: false, nextRefreshAt: now + 60_000 };
  } catch (error) {
    console.error(JSON.stringify({
      message: "quota_claim_failed",
      error: error instanceof Error ? error.message : String(error),
    }));
    return { ok: false, nextRefreshAt: now + 60_000 };
  }
}

export class BraveQuota {
  constructor(private readonly ctx: DurableObjectState) {}

  async fetch(request: Request): Promise<Response> {
    const fallbackNow = Date.now();
    let now = fallbackNow;
    let seed: number | null = null;
    try {
      const body = await request.json() as { now?: unknown; seed?: unknown };
      if (typeof body.now === "number" && Number.isFinite(body.now)) now = body.now;
      if (typeof body.seed === "number" && Number.isFinite(body.seed)) seed = body.seed;
    } catch {
      return Response.json({ ok: false, nextRefreshAt: fallbackNow + 60_000 });
    }

    const stored = await this.ctx.storage.get<QuotaState>(QUOTA_KEY);
    const result = claimBraveQuota(stored ?? { claims: [] }, now, seed);
    await this.ctx.storage.put(QUOTA_KEY, result.state);
    return Response.json(result.decision);
  }
}

function normalizeClaims(claims: number[], now: number): number[] {
  const cutoff = now - BRAVE_DAILY_WINDOW_MS;
  return [...new Set(claims.filter((claim) => Number.isFinite(claim) && claim > cutoff && claim <= now))]
    .sort((left, right) => left - right);
}
