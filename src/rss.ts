import { resolveImageUrl } from "./image-url";
import type { FeedSnapshot, NewsItem } from "./types";

const CHANNEL_TITLE = "国光量子 · 量子产业新闻聚合";
const CHANNEL_AUTHOR = "AI 研究小组";
const CHANNEL_LINK = "https://www.ggquanta.com/";
const CHANNEL_DESCRIPTION = "国光量子 AI 研究小组维护的量子产业新闻聚合。收录量子计算、量子通信、量子安全、量子测量、量子探测与量智融合等领域的公开报道，跟踪技术进展、产品落地、产业合作与政策动态。每条新闻保留原标题、摘要与出处，详情以原始报道为准。";
const CHANNEL_COPYRIGHT = "版权所有 © 2026 北京中科国光量子科技有限公司。本新闻源的编排归国光量子所有。所收录新闻的标题、摘要、图片及其他内容版权归原作者与原始出处所有，本源仅作索引，不代表认可原文立场。未经权利人许可，不得将本源或其中条目用于商业转载。";

export function renderRss(snapshot: FeedSnapshot, selfUrl: string): string {
  const { params, fetchedAt, items } = snapshot;

  const rows = [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">`,
    `<channel>`,
    element("title", CHANNEL_TITLE),
    element("link", CHANNEL_LINK),
    element("description", CHANNEL_DESCRIPTION),
    element("copyright", CHANNEL_COPYRIGHT),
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
