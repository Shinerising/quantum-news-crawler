import { describe, expect, it } from "vitest";
import { BRAVE_INTERVAL_MS } from "../src/limits";
import { BRAVE_DAILY_WINDOW_MS, claimBraveQuota, createMemorySlot } from "../src/quota";

describe("claimBraveQuota", () => {
  const start = Date.UTC(2026, 11, 8, 0, 0, 0);

  it("allows a call every 12 hours and blocks a third inside 24 hours", () => {
    const first = claimBraveQuota({ claims: [] }, start);
    const second = claimBraveQuota(first.state, start + BRAVE_INTERVAL_MS);
    const early = claimBraveQuota(second.state, start + BRAVE_INTERVAL_MS + 60 * 60 * 1000);
    const third = claimBraveQuota(second.state, start + BRAVE_DAILY_WINDOW_MS);

    expect(first.decision.ok).toBe(true);
    expect(second.decision.ok).toBe(true);
    expect(early.decision.ok).toBe(false);
    expect(third.decision.ok).toBe(true);
    expect(third.state.claims).toEqual([start + BRAVE_INTERVAL_MS, start + BRAVE_DAILY_WINDOW_MS]);
  });

  it("keeps the daily cap when two claims were recorded close together", () => {
    const first = Date.UTC(2026, 11, 8, 1, 0, 0);
    const second = first + 60_000;
    const blocked = claimBraveQuota({ claims: [first, second] }, second + BRAVE_INTERVAL_MS);
    expect(blocked.decision).toEqual({
      ok: false,
      nextRefreshAt: first + BRAVE_DAILY_WINDOW_MS,
    });
    expect(blocked.state.claims).toEqual([first, second]);
  });

  it("seeds an empty quota from the previous KV timestamp without calling again", () => {
    const seed = start - 60 * 60 * 1000;
    const seeded = claimBraveQuota({ claims: [] }, start, seed);
    expect(seeded.decision).toEqual({ ok: false, nextRefreshAt: seed + BRAVE_INTERVAL_MS });
    expect(seeded.state.claims).toEqual([seed]);
  });

  it("lets only one of several simultaneous claims through", async () => {
    const slot = createMemorySlot();
    const results = await Promise.all([slot.claim(start), slot.claim(start), slot.claim(start)]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    const follow = await slot.claim(start + 1_000);
    expect(follow.ok).toBe(false);
  });
});
