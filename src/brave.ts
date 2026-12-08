import { resolveImageUrl } from "./image-url";
import type { FeedQuery, NewsItem } from "./types";

const NEWS_ENDPOINT = "https://api.search.brave.com/res/v1/news/search";

export class BraveSearchError extends Error {
  readonly status: number;
  readonly code: string | undefined;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = "BraveSearchError";
    this.status = status;
    this.code = code;
  }
}

interface BraveNewsResult {
  title?: unknown;
  url?: unknown;
  description?: unknown;
  page_age?: unknown;
  page_fetched?: unknown;
  breaking?: unknown;
  thumbnail?: { src?: unknown; original?: unknown };
  meta_url?: { hostname?: unknown };
  profile?: { name?: unknown };
  extra_snippets?: unknown;
}

interface BraveErrorBody {
  error?: { code?: unknown; detail?: unknown };
}

export function buildBraveNewsUrl(query: FeedQuery): URL {
  const url = new URL(NEWS_ENDPOINT);
  url.searchParams.set("q", query.q);
  url.searchParams.set("search_lang", query.searchLang);
  url.searchParams.set("ui_lang", query.uiLang);
  url.searchParams.set("country", query.country);
  url.searchParams.set("safesearch", query.safesearch);
  url.searchParams.set("count", String(query.count));
  url.searchParams.set("freshness", query.freshness);
  url.searchParams.set("spellcheck", "false");
  url.searchParams.set("extra_snippets", "true");
  return url;
}

export async function searchBraveNews(
  apiKey: string,
  query: FeedQuery,
  fetchImpl: typeof fetch = fetch,
): Promise<NewsItem[]> {
  const response = await fetchImpl(buildBraveNewsUrl(query), {
    method: "GET",
    headers: {
      Accept: "application/json",
      "Accept-Encoding": "gzip",
      "User-Agent": "quantum-news-crawler/1.0",
      "X-Subscription-Token": apiKey,
    },
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    throw await toBraveError(response);
  }

  let payload: { results?: unknown };
  try {
    payload = (await response.json()) as { results?: unknown };
  } catch {
    throw new BraveSearchError("Brave News Search 返回了无法解析的响应", response.status);
  }

  const results = Array.isArray(payload.results) ? payload.results : [];
  const items: NewsItem[] = [];
  const seen = new Set<string>();
  for (const result of results) {
    const item = toNewsItem(result);
    if (!item || seen.has(item.url)) continue;
    seen.add(item.url);
    items.push(item);
  }
  return items;
}

async function toBraveError(response: Response): Promise<BraveSearchError> {
  let code: string | undefined;
  try {
    const body = (await response.json()) as BraveErrorBody;
    if (typeof body.error?.code === "string") code = body.error.code;
  } catch {
    code = undefined;
  }
  const suffix = code ? ` ${code}` : "";
  return new BraveSearchError(`Brave News Search 拒绝了请求（${response.status}${suffix}）`, response.status, code);
}

function toNewsItem(value: unknown): NewsItem | null {
  if (!value || typeof value !== "object") return null;
  const result = value as BraveNewsResult;
  if (typeof result.title !== "string" || typeof result.url !== "string") return null;
  const title = cleanText(result.title);
  const url = result.url.trim();
  if (!title || !isHttpUrl(url)) return null;

  const summary = buildSummary(result.description, result.extra_snippets);
  const thumbnail = firstImageUrl(result.thumbnail?.src, result.thumbnail?.original);
  const publishedAt = firstDate(result.page_age, result.page_fetched);
  const source = firstText(result.profile?.name, result.meta_url?.hostname);

  return {
    title,
    url,
    summary,
    thumbnail,
    publishedAt,
    source,
    breaking: result.breaking === true,
  };
}

function buildSummary(description: unknown, extraSnippets: unknown): string {
  const parts: string[] = [];
  if (typeof description === "string" && description.trim()) parts.push(cleanText(description));
  if (Array.isArray(extraSnippets)) {
    for (const snippet of extraSnippets) {
      if (typeof snippet !== "string") continue;
      const text = cleanText(snippet);
      if (text && !parts.includes(text)) parts.push(text);
    }
  }
  return parts.join("\n\n");
}

function firstImageUrl(...values: unknown[]): string | null {
  const candidates: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (isHttpUrl(trimmed)) candidates.push(trimmed);
  }
  for (const candidate of candidates) {
    const resolved = resolveImageUrl(candidate);
    if (resolved !== candidate && isHttpUrl(resolved)) return resolved;
  }
  return candidates[0] ?? null;
}

function firstDate(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value !== "string" || !value.trim()) continue;
    const parsed = Date.parse(value.trim());
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return null;
}

function firstText(...values: unknown[]): string | null {
  for (const value of values) {
    if (typeof value !== "string") continue;
    const text = cleanText(value);
    if (text) return text;
  }
  return null;
}

function cleanText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
