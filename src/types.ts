export type FeedSort = "relevance" | "newest" | "oldest";

export interface FeedQuery {
  q: string;
  searchLang: string;
  uiLang: string;
  country: string;
  safesearch: "off" | "moderate" | "strict";
  count: number;
  freshness: string;
}

export interface FeedView {
  sort: FeedSort;
  count: number;
}

export interface NewsItem {
  title: string;
  url: string;
  summary: string;
  thumbnail: string | null;
  publishedAt: string | null;
  source: string | null;
  breaking: boolean;
  firstSeenAt?: string;
  rank?: number | null;
}

export interface FeedSnapshot {
  params: FeedQuery;
  fetchedAt: string;
  items: NewsItem[];
}
