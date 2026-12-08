import { describe, expect, it } from "vitest";
import { buildBraveNewsUrl, searchBraveNews } from "../src/brave";
import type { FeedQuery } from "../src/types";

const query: FeedQuery = {
  q: "quantum computing",
  searchLang: "en",
  uiLang: "en-US",
  country: "ALL",
  safesearch: "strict",
  count: 20,
  freshness: "pw",
};

describe("searchBraveNews", () => {
  it("builds one news search request and keeps the key out of the URL", () => {
    const url = buildBraveNewsUrl(query);
    expect(url.origin + url.pathname).toBe("https://api.search.brave.com/res/v1/news/search");
    expect(url.searchParams.get("q")).toBe("quantum computing");
    expect(url.searchParams.get("spellcheck")).toBe("false");
    expect(url.searchParams.get("extra_snippets")).toBe("true");
    expect(url.searchParams.get("count")).toBe("20");
  });

  it("maps title, summary, thumbnail, and date, and drops unsafe URLs", async () => {
    const items = await searchBraveNews("secret-key", query, async (input, init) => {
      expect(String(input)).toContain("https://api.search.brave.com/res/v1/news/search");
      expect(String(input)).not.toContain("secret-key");
      expect(new Headers(init?.headers).get("X-Subscription-Token")).toBe("secret-key");
      return new Response(JSON.stringify({
        results: [
          {
            title: "  Quantum leap  ",
            url: "https://news.example/story",
            description: "First summary",
            extra_snippets: ["First summary", "More detail"],
            page_age: "not a date",
            page_fetched: "2026-12-07T03:04:05Z",
            thumbnail: { src: "javascript:alert(1)", original: "https://img.example/t.jpg" },
            profile: { name: "Example News" },
            breaking: true,
          },
          { title: "Skip me", url: "javascript:alert(1)" },
          { title: "Quantum leap", url: "https://news.example/story" },
        ],
      }));
    });

    expect(items).toEqual([
      {
        title: "Quantum leap",
        url: "https://news.example/story",
        summary: "First summary\n\nMore detail",
        thumbnail: "https://img.example/t.jpg",
        publishedAt: "2026-12-07T03:04:05.000Z",
        source: "Example News",
        breaking: true,
      },
    ]);
  });

  it("stores the original image behind a Brave thumbnail proxy", async () => {
    const items = await searchBraveNews("secret-key", query, async () => new Response(JSON.stringify({
      results: [{
        title: "Quantum leap",
        url: "https://news.example/story",
        thumbnail: {
          src: "https://imgs.search.brave.com/sqnV2c63pTF9TouiWqTdobtHWuZQGnRj2awDhvPuYjI/rs:fit:200:200:1:0/g:ce/aHR0cHM6Ly9uLnNp/bmFpbWcuY24vc3Bp/ZGVyMjAyNjEyMDcv/MTk5L3cxMDgwaDcx/OS8yMDI2MTIwNy84/MWQxLWNlOGQ2Mzk0/YmI4YzgyOTZmMDIx/NmMwMTg2NzFmZGIy/LmpwZw",
        },
      }],
    })));
    expect(items[0]?.thumbnail).toBe(
      "https://n.sinaimg.cn/spider20261207/199/w1080h719/20261207/81d1-ce8d6394bb8c8296f0216c018671fdb2.jpg",
    );
  });

  it("reports Brave error codes without the response body", async () => {
    await expect(searchBraveNews("secret-key", query, async () => {
      return new Response(JSON.stringify({
        error: { code: "QUOTA_LIMITED", detail: "secret-key should not leak" },
      }), { status: 429 });
    })).rejects.toThrow("429 QUOTA_LIMITED");
  });
});
