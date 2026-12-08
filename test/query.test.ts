import { describe, expect, it } from "vitest";
import { defaultsFromEnv, parseFeedQuery, type FeedDefaults } from "../src/query";

const defaults: FeedDefaults = {
  q: "quantum computing",
  searchLang: "en",
  uiLang: "en-US",
  country: "ALL",
  safesearch: "strict",
  count: "20",
  freshness: "pw",
};

describe("parseFeedQuery", () => {
  it("uses configured defaults", () => {
    const parsed = parseFeedQuery(new URLSearchParams(), defaults);
    expect(parsed).toEqual({
      ok: true,
      query: {
        q: "quantum computing",
        searchLang: "en",
        uiLang: "en-US",
        country: "ALL",
        safesearch: "strict",
        count: 20,
        freshness: "pw",
      },
      view: { sort: "newest", count: 20 },
    });
  });

  it("accepts aliases and normalizes language and country", () => {
    const parsed = parseFeedQuery(
      new URLSearchParams("keywords=量子计算&lang=ZH-HANS&ui_lang=zh-cn&country=cn&freshness=PD&count=10"),
      defaults,
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.query).toMatchObject({
      q: "量子计算",
      searchLang: "zh-hans",
      uiLang: "zh-CN",
      country: "CN",
      freshness: "pd",
      count: 20,
    });
    expect(parsed.view).toEqual({ sort: "newest", count: 10 });
  });

  it("treats sort and count as a view and keeps the Brave query count", () => {
    const parsed = parseFeedQuery(new URLSearchParams("sort=newest&limit=3"), defaults);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.query.count).toBe(20);
    expect(parsed.view).toEqual({ sort: "newest", count: 3 });
  });

  it("rejects an unknown sort and conflicting display counts", () => {
    const parsed = parseFeedQuery(new URLSearchParams("order=popular&count=5&limit=6"), defaults);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.join("\n")).toContain("sort");
    expect(parsed.errors.join("\n")).toContain("条数");
  });

  it("rejects conflicting aliases and unsupported values", () => {
    const parsed = parseFeedQuery(
      new URLSearchParams("q=quantum&keywords=photonics&lang=zz&count=0&freshness=2026-02-31to2026-03-01"),
      defaults,
    );
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.errors.join("\n")).toContain("关键词");
    expect(parsed.errors.join("\n")).toContain("zz");
    expect(parsed.errors.join("\n")).toContain("count");
    expect(parsed.errors.join("\n")).toContain("freshness");
  });

  it("rejects a reversed date range", () => {
    const parsed = parseFeedQuery(new URLSearchParams("freshness=2026-02-02to2026-02-01"), defaults);
    expect(parsed.ok).toBe(false);
  });

  it("accepts a real date range", () => {
    const parsed = parseFeedQuery(new URLSearchParams("freshness=2026-01-01to2026-01-31"), defaults);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.query.freshness).toBe("2026-01-01to2026-01-31");
  });

  it("reads worker variables", () => {
    expect(defaultsFromEnv({
      DEFAULT_QUERY: "quantum computing",
      DEFAULT_SEARCH_LANG: "en",
      DEFAULT_UI_LANG: "en-US",
      DEFAULT_COUNTRY: "ALL",
      DEFAULT_FRESHNESS: "pw",
      DEFAULT_COUNT: "20",
      DEFAULT_SAFESEARCH: "strict",
    })).toEqual(defaults);
  });
});
