import { describe, expect, it } from "vitest";
import { BRAVE_INTERVAL_MS, slotStatus } from "../src/limits";

describe("slotStatus", () => {
  const last = 1_700_000_000_000;

  it("allows the first fetch", () => {
    expect(slotStatus(null, last)).toEqual({ allowed: true, nextRefreshAt: null });
  });

  it("blocks until a full 12 hours have elapsed", () => {
    expect(slotStatus(last, last + BRAVE_INTERVAL_MS - 1)).toEqual({
      allowed: false,
      nextRefreshAt: last + BRAVE_INTERVAL_MS,
    });
  });

  it("allows a fetch at exactly 12 hours", () => {
    expect(slotStatus(last, last + BRAVE_INTERVAL_MS)).toEqual({
      allowed: true,
      nextRefreshAt: null,
    });
  });
});
