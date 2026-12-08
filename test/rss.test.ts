import { describe, expect, it } from "vitest";
import { renderRss } from "../src/rss";
import type { FeedSnapshot } from "../src/types";

const snapshot: FeedSnapshot = {
  params: {
    q: "A & B",
    searchLang: "zh-hans",
    uiLang: "zh-CN",
    country: "CN",
    safesearch: "moderate",
    count: 5,
    freshness: "pd",
  },
  fetchedAt: "2026-12-08T00:00:00.000Z",
  items: [
    {
      title: "Tom & Jerry <lab>\u0001",
      url: "https://news.example/a?x=1&y=2",
      summary: "Atoms & lasers\nNext line",
      thumbnail: "https://img.example/t.jpg?x=1&y=2",
      publishedAt: "2026-12-07T00:00:00.000Z",
      source: "Example News",
      breaking: true,
    },
  ],
};

describe("renderRss", () => {
  it("emits RSS fields, a thumbnail, and escaped summary HTML", () => {
    const xml = renderRss(snapshot, "https://feed.example/feed.xml?q=A&b=2");

    expect(xml.startsWith(`<?xml version="1.0" encoding="UTF-8"?>`)).toBe(true);
    expect(xml).toContain(`xmlns:media="http://search.yahoo.com/mrss/"`);
    expect(xml).toContain("<title>国光量子 · 量子产业新闻聚合</title>");
    expect(xml).toContain("<link>https://www.ggquanta.com/</link>");
    expect(xml).toContain("国光量子 AI 研究小组整理的量子产业新闻。圈里最近发生的事，集中放在这里。");
    expect(xml).toContain("<copyright>版权所有 © 2026 北京中科国光量子科技有限公司。");
    expect(xml).toContain("<dc:creator>AI 研究小组</dc:creator>");
    expect(xml).toContain("<atom:name>AI 研究小组</atom:name>");
    expect(xml).not.toContain("量子新闻：");
    expect(xml).not.toContain("Brave");
    expect(xml).toContain(`<atom:link href="https://feed.example/feed.xml?q=A&amp;b=2"`);
    expect(xml).toContain("<ttl>720</ttl>");
    expect(xml).toContain("<title>Tom &amp; Jerry &lt;lab&gt;</title>");
    expect(xml).toContain(`<link>https://news.example/a?x=1&amp;y=2</link>`);
    expect(xml).toContain(`<guid isPermaLink="true">https://news.example/a?x=1&amp;y=2</guid>`);
    expect(xml).toContain("<category>breaking</category>");
    expect(xml).toContain(`<source url="https://news.example">Example News</source>`);
    expect(xml).toContain(`<media:thumbnail url="https://img.example/t.jpg?x=1&amp;y=2"/>`);
    expect(xml).toContain(`<media:content url="https://img.example/t.jpg?x=1&amp;y=2" medium="image"/>`);
    expect(xml).toContain("Atoms &amp;amp; lasers&lt;br/&gt;Next line&lt;br/&gt;&lt;img src=&quot;https://img.example/t.jpg?x=1&amp;amp;y=2&quot;");
    expect(xml).toContain("<pubDate>");
    expect(xml).not.toContain("\u0001");
  });
});
