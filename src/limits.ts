/** Brave News Search may run at most once per worker per this window. */
export const BRAVE_INTERVAL_MS = 12 * 60 * 60 * 1000;

export const LAST_FETCH_KEY = "meta:last-brave-fetch";

export function readTimestamp(value: string | null): number | null {
  if (value === null || value.trim() === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return parsed;
}

export function slotStatus(
  lastFetchMs: number | null,
  now: number,
): { allowed: boolean; nextRefreshAt: number | null } {
  if (lastFetchMs === null) {
    return { allowed: true, nextRefreshAt: null };
  }
  const nextRefreshAt = lastFetchMs + BRAVE_INTERVAL_MS;
  if (now >= nextRefreshAt) {
    return { allowed: true, nextRefreshAt: null };
  }
  return { allowed: false, nextRefreshAt };
}
