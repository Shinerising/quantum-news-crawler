import { resolveImageUrl } from "./image-url";
import type { FeedSnapshot, NewsItem } from "./types";

const CHANNEL_TITLE = "国光量子 · 量子产业新闻聚合";
const CHANNEL_AUTHOR = "AI 研究小组";

export function renderRss(
  snapshot: FeedSnapshot,
  selfUrl: string,
  options: { stale?: boolean } = {},
): string {
  const { params, fetchedAt, items } = snapshot;
  const description = [
    `Brave News Search 的「${params.q}」结果。`,
    `语言 ${params.searchLang}，界面 ${params.uiLang}，地区 ${params.country}，新鲜度 ${params.freshness}。`,
    `缓存时间 ${fetchedAt}。全站每 12 小时最多向 Brave 请求 1 次。`,
    options.stale ? "本次返回的是更早的缓存，本轮没有新的 Brave 请求。" : "",
  ].join("");

  const rows = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">`,
    `<channel>`,
    element("title", CHANNEL_TITLE),
    element("link", selfUrl),
    element("description", description),
    element("dc:creator", CHANNEL_AUTHOR),
    `<atom:author><atom:name>${xmlEscape(CHANNEL_AUTHOR)}</atom:name></atom:author>`,
    element("language", params.searchLang),
    element("lastBuildDate", toRfc822(fetchedAt)),
    element("ttl", "720"),
    element("generator", "quantum-news-crawler"),
    `<atom:link href="${xmlEscape(selfUrl)}" rel="self" type="application/rss+xml"/>`,
    ...items.map(renderItem),
    `</channel>`,
    `</rss>`,
  ];
  return `${rows.filter((row) => row !== "").join("\n")}\n`;
}

function renderItem(item: NewsItem): string {
  const lines = [
    `<item>`,
    element("title", item.title),
    element("link", item.url),
    `<guid isPermaLink="true">${xmlEscape(item.url)}</guid>`,
  ];
  const thumbnail = item.thumbnail ? resolveImageUrl(item.thumbnail) : null;
  const description = renderDescription(item.summary, thumbnail);
  if (description) lines.push(element("description", description));
  if (item.publishedAt) {
    const pubDate = toRfc822(item.publishedAt);
    if (pubDate) lines.push(element("pubDate", pubDate));
  }
  const source = renderSource(item);
  if (source) lines.push(source);
  if (item.breaking) lines.push(element("category", "breaking"));
  if (thumbnail) {
    const url = xmlEscape(thumbnail);
    lines.push(`<media:thumbnail url="${url}"/>`);
    lines.push(`<media:content url="${url}" medium="image"/>`);
  }
  lines.push(`</item>`);
  return lines.join("\n");
}

export function renderDescription(summary: string, thumbnail: string | null): string {
  let html = xmlText(summary).replaceAll("\n", "<br/>");
  if (thumbnail) {
    const image = `<img src="${xmlText(thumbnail)}" alt="" />`;
    html = html ? `${html}<br/>${image}` : image;
  }
  return html;
}

function renderSource(item: NewsItem): string {
  if (!item.source) return "";
  const origin = originOf(item.url);
  if (!origin) return element("source", item.source);
  return `<source url="${xmlEscape(origin)}">${xmlEscape(item.source)}</source>`;
}

function originOf(value: string): string {
  try {
    return new URL(value).origin;
  } catch {
    return "";
  }
}

function element(name: string, value: string): string {
  if (!value) return "";
  return `<${name}>${xmlEscape(value)}</${name}>`;
}

function xmlText(value: string): string {
  return stripInvalidXml(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function xmlEscape(value: string): string {
  return `${xmlText(value).replaceAll("'", "&apos;")}`;
}

function stripInvalidXml(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "");
}

function toRfc822(value: string): string {
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return "";
  return new Date(parsed).toUTCString();
}
