import type { FeedQuery } from "./types";

const SEARCH_LANGS = new Set([
  "ar", "eu", "bn", "bg", "ca", "zh-hans", "zh-hant", "hr", "cs", "da", "nl", "en", "en-gb",
  "et", "fi", "fr", "gl", "de", "el", "gu", "he", "hi", "hu", "is", "it", "ja", "jp", "kn",
  "ko", "lv", "lt", "ms", "ml", "mr", "nb", "pl", "pt-br", "pt-pt", "pa", "ro", "ru", "sr",
  "sk", "sl", "es", "sv", "ta", "te", "th", "tr", "uk", "vi",
]);

const UI_LANGS = new Set([
  "es-AR", "en-AU", "de-AT", "nl-BE", "fr-BE", "pt-BR", "en-CA", "fr-CA", "es-CL", "da-DK",
  "fi-FI", "fr-FR", "de-DE", "el-GR", "zh-HK", "en-IN", "en-ID", "it-IT", "ja-JP", "ko-KR",
  "en-MY", "es-MX", "nl-NL", "en-NZ", "no-NO", "zh-CN", "pl-PL", "en-PH", "ru-RU", "en-ZA",
  "es-ES", "sv-SE", "fr-CH", "de-CH", "zh-TW", "tr-TR", "en-GB", "en-US", "es-US",
]);

const COUNTRIES = new Set([
  "AR", "AU", "AT", "BE", "BR", "CA", "CL", "DK", "FI", "FR", "DE", "GR", "HK", "IN", "ID",
  "IT", "JP", "KR", "MY", "MX", "NL", "NZ", "NO", "CN", "PL", "PT", "PH", "RU", "SA", "ZA",
  "ES", "SE", "CH", "TW", "TR", "GB", "US", "ALL",
]);

const SAFESEARCH = new Set(["off", "moderate", "strict"]);
const RELATIVE_FRESHNESS = new Set(["pd", "pw", "pm", "py"]);

export interface FeedDefaults {
  q: string;
  searchLang: string;
  uiLang: string;
  country: string;
  safesearch: string;
  count: string;
  freshness: string;
}

export interface EnvDefaults {
  DEFAULT_QUERY: string;
  DEFAULT_SEARCH_LANG: string;
  DEFAULT_UI_LANG: string;
  DEFAULT_COUNTRY: string;
  DEFAULT_FRESHNESS: string;
  DEFAULT_COUNT: string;
  DEFAULT_SAFESEARCH: string;
}

export function defaultsFromEnv(env: EnvDefaults): FeedDefaults {
  return {
    q: env.DEFAULT_QUERY,
    searchLang: env.DEFAULT_SEARCH_LANG,
    uiLang: env.DEFAULT_UI_LANG,
    country: env.DEFAULT_COUNTRY,
    safesearch: env.DEFAULT_SAFESEARCH,
    count: env.DEFAULT_COUNT,
    freshness: env.DEFAULT_FRESHNESS,
  };
}

export function parseFeedQuery(
  params: URLSearchParams,
  defaults: FeedDefaults,
): { ok: true; query: FeedQuery } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const q = normalizeQuery(pickAlias(params, ["q", "query", "keywords"], "关键词", errors) ?? defaults.q);
  const searchLang = normalizeSearchLang(
    pickAlias(params, ["search_lang", "lang"], "搜索语言", errors) ?? defaults.searchLang,
  );
  const uiLang = normalizeUiLang(pickAlias(params, ["ui_lang"], "界面语言", errors) ?? defaults.uiLang);
  const country = (pickAlias(params, ["country"], "国家", errors) ?? defaults.country).trim().toUpperCase();
  const safesearch = (pickAlias(params, ["safesearch"], "安全搜索", errors) ?? defaults.safesearch)
    .trim()
    .toLowerCase();
  const countRaw = (pickAlias(params, ["count"], "条数", errors) ?? defaults.count).trim();
  const freshnessRaw = (pickAlias(params, ["freshness"], "新鲜度", errors) ?? defaults.freshness).trim();

  if (!q) errors.push("关键词不能为空");
  if (q.length > 400) errors.push("关键词最长 400 个字符");
  if (q.split(/\s+/).filter(Boolean).length > 50) errors.push("关键词最多 50 个词");
  if (!SEARCH_LANGS.has(searchLang)) errors.push(`不支持的搜索语言：${searchLang}`);
  if (!UI_LANGS.has(uiLang)) errors.push(`不支持的界面语言：${uiLang}`);
  if (!COUNTRIES.has(country)) errors.push(`不支持的国家或地区：${country}`);
  if (!SAFESEARCH.has(safesearch)) errors.push(`不支持的安全搜索级别：${safesearch}`);

  const count = Number(countRaw);
  if (!/^\d+$/.test(countRaw) || count < 1 || count > 50) {
    errors.push("count 必须是 1 到 50 的整数");
  }

  const freshness = normalizeFreshness(freshnessRaw);
  if (!freshness) errors.push("freshness 只能是 pd、pw、pm、py，或 YYYY-MM-DDtoYYYY-MM-DD");

  if (errors.length > 0 || !freshness || !isSafesearch(safesearch)) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    query: {
      q,
      searchLang,
      uiLang,
      country,
      safesearch,
      count,
      freshness,
    },
  };
}

function pickAlias(
  params: URLSearchParams,
  names: string[],
  label: string,
  errors: string[],
): string | undefined {
  const present = names.flatMap((name) => {
    const value = params.get(name);
    return value === null ? [] : [{ name, value: value.trim() }];
  });
  if (present.length === 0) return undefined;
  const distinct = new Set(present.map((item) => item.value));
  if (distinct.size > 1) {
    errors.push(`${label} 的参数 ${names.join("、")} 同时出现且不一致`);
  }
  const selected = present[0]?.value;
  return selected ? selected : undefined;
}

function normalizeQuery(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function normalizeSearchLang(value: string): string {
  return value.trim().toLowerCase();
}

function normalizeUiLang(value: string): string {
  const parts = value.trim().split("-");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return value.trim();
  return `${parts[0].toLowerCase()}-${parts[1].toUpperCase()}`;
}

function normalizeFreshness(value: string): string | null {
  const lowered = value.toLowerCase();
  if (RELATIVE_FRESHNESS.has(lowered)) return lowered;
  const match = /^(\d{4}-\d{2}-\d{2})to(\d{4}-\d{2}-\d{2})$/.exec(value);
  if (!match?.[1] || !match[2] || !isUtcDate(match[1]) || !isUtcDate(match[2]) || match[1] > match[2]) {
    return null;
  }
  return `${match[1]}to${match[2]}`;
}

function isUtcDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match?.[1] || !match[2] || !match[3]) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function isSafesearch(value: string): value is FeedQuery["safesearch"] {
  return value === "off" || value === "moderate" || value === "strict";
}
