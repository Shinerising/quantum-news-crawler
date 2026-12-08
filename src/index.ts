import { Hono, type Context } from "hono";
import { getOrRefreshFeed, refreshScheduledFeed, type FeedResult } from "./feed-service";
import { BRAVE_INTERVAL_MS } from "./limits";
import { applyFeedView } from "./news-cache";
import { BraveQuota, claimFromBinding } from "./quota";
import { defaultsFromEnv, parseFeedQuery } from "./query";
import { renderRss } from "./rss";
import type { FeedView } from "./types";
import { kvFromBinding, type KvStore } from "./store";

type AppContext = Context<{ Bindings: CloudflareBindings }>;

const app = new Hono<{ Bindings: CloudflareBindings }>();

app.use("*", async (c, next) => {
  const started = Date.now();
  await next();
  console.log(JSON.stringify({
    message: "request",
    method: c.req.method,
    path: c.req.path,
    status: c.res.status,
    durationMs: Date.now() - started,
  }));
});

app.get("/", (c) => {
  return c.json({
    name: "quantum-news-crawler",
    feed: "/feed",
    health: "/health",
    limit: "全站任意 24 小时最多请求 2 次 Brave News Search，且两次至少间隔 12 小时。检索结果先写入 KV；刚刷新的响应使用这份结果，之后的请求从 KV 读取。默认按时间从新到旧。",
    parameters: {
      q: "关键词，也可用 query 或 keywords。不填则使用 Worker 默认关键词",
      search_lang: "搜索语言，也可用 lang。例如 en、zh-hans",
      ui_lang: "界面语言，例如 en-US、zh-CN",
      country: "国家代码或 ALL",
      freshness: "pd、pw、pm、py，或 YYYY-MM-DDtoYYYY-MM-DD",
      count: "RSS 输出条数，也可用 limit。1 到 100，默认与 DEFAULT_COUNT 相同",
      sort: "newest、oldest、relevance，也可用 order。默认 newest",
      safesearch: "off、moderate、strict",
    },
  });
});

app.get("/health", (c) => c.json({ ok: true }));
app.get("/feed", serveFeed);
app.get("/feed.xml", serveFeed);
app.get("/rss", serveFeed);
app.get("/rss.xml", serveFeed);
app.notFound((c) => c.text("未找到。可用路径：/、/health、/feed、/feed.xml", 404));
app.onError((error, c) => {
  console.error(JSON.stringify({
    message: "unhandled_error",
    error: error instanceof Error ? error.message : String(error),
  }));
  return c.text("服务暂时不可用", 500);
});

async function serveFeed(c: AppContext): Promise<Response> {
  const requestUrl = new URL(c.req.url);
  const parsed = parseFeedQuery(requestUrl.searchParams, defaultsFromEnv(c.env));
  if (!parsed.ok) return c.text(parsed.errors.join("\n"), 400);

  const now = Date.now();
  const kv = kvFromBinding(c.env.NEWS_CACHE);
  const result = await getOrRefreshFeed({
    kv,
    slot: braveSlot(c.env, kv),
    apiKey: c.env.BRAVE_API_KEY || "",
    query: parsed.query,
    now,
  });
  return feedResponse(c, result, parsed.view, requestUrl.toString(), now);
}

function feedResponse(c: AppContext, result: FeedResult, view: FeedView, selfUrl: string, now: number): Response {
  if (!result.snapshot) {
    const retrySeconds = retryAfterSeconds(result.nextRefreshAt, now);
    if (result.missingKey || result.rateLimited) {
      const message = result.missingKey
        ? "未配置 BRAVE_API_KEY"
        : `Brave Search 任意 24 小时最多请求 2 次，且两次至少间隔 12 小时。请在 ${retrySeconds} 秒后重试。`;
      return c.text(message, 503, {
        "Cache-Control": "no-store",
        "Retry-After": String(retrySeconds),
      });
    }
    return c.text(result.error ?? "暂时无法获取新闻", 502, { "Cache-Control": "no-store" });
  }

  const viewed = applyFeedView(result.snapshot.items, view);
  return c.body(renderRss({ ...result.snapshot, items: viewed }, selfUrl, { stale: result.stale }), 200, {
    "Content-Type": "application/rss+xml; charset=utf-8",
    "Cache-Control": "public, max-age=600",
    "X-Feed-Fetched-At": result.snapshot.fetchedAt,
    "X-Feed-Cache": result.fetchedNow ? "miss" : "hit",
    "X-Feed-Stale": result.stale ? "1" : "0",
    "X-Feed-Count": String(viewed.length),
    "X-Feed-Sort": view.sort,
  });
}

function retryAfterSeconds(nextRefreshAt: number | null, now: number): number {
  const target = nextRefreshAt ?? now + BRAVE_INTERVAL_MS;
  return Math.max(1, Math.ceil((target - now) / 1000));
}

export { BraveQuota };

function braveSlot(env: CloudflareBindings, kv: KvStore) {
  return {
    claim: (now: number) => claimFromBinding(env.BRAVE_QUOTA, kv, now),
  };
}

export default {
  fetch(request, env, ctx) {
    return app.fetch(request, env, ctx);
  },
  async scheduled(controller, env, ctx) {
    console.log(JSON.stringify({
      message: "scheduled_start",
      cron: controller.cron,
      scheduledTime: controller.scheduledTime,
    }));
    const task = runScheduled(env);
    ctx.waitUntil(task);
    await task;
  },
} satisfies ExportedHandler<CloudflareBindings>;

async function runScheduled(env: CloudflareBindings): Promise<void> {
  try {
    const parsed = parseFeedQuery(new URLSearchParams(), defaultsFromEnv(env));
    if (!parsed.ok) {
      console.error(JSON.stringify({ message: "scheduled_invalid_defaults", errors: parsed.errors }));
      return;
    }
    const kv = kvFromBinding(env.NEWS_CACHE);
    await refreshScheduledFeed({
      kv,
      slot: braveSlot(env, kv),
      apiKey: env.BRAVE_API_KEY || "",
      fallback: parsed.query,
      now: Date.now(),
    });
  } catch (error) {
    console.error(JSON.stringify({
      message: "scheduled_failed",
      error: error instanceof Error ? error.message : String(error),
    }));
  }
}
