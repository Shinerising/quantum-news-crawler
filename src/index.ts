import { Hono, type Context } from "hono";
import { getOrRefreshFeed, refreshScheduledFeed, type FeedResult } from "./feed-service";
import { BRAVE_INTERVAL_MS } from "./limits";
import { defaultsFromEnv, parseFeedQuery } from "./query";
import { renderRss } from "./rss";
import { kvFromBinding } from "./store";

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
    feed: "/feed.xml",
    health: "/health",
    limit: "全站每 12 小时最多请求 1 次 Brave News Search，结果按查询条件缓存在 KV。",
    parameters: {
      q: "关键词，也可用 query 或 keywords。默认 quantum computing",
      search_lang: "搜索语言，也可用 lang。例如 en、zh-hans",
      ui_lang: "界面语言，例如 en-US、zh-CN",
      country: "国家代码或 ALL",
      freshness: "pd、pw、pm、py，或 YYYY-MM-DDtoYYYY-MM-DD",
      count: "1 到 50",
      safesearch: "off、moderate、strict",
    },
  });
});

app.get("/health", (c) => c.json({ ok: true }));
app.get("/feed.xml", serveFeed);
app.get("/rss", serveFeed);
app.get("/rss.xml", serveFeed);
app.notFound((c) => c.text("未找到。可用路径：/、/health、/feed.xml", 404));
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
  const result = await getOrRefreshFeed({
    kv: kvFromBinding(c.env.NEWS_CACHE),
    apiKey: c.env.BRAVE_API_KEY || "",
    query: parsed.query,
    now,
  });
  return feedResponse(c, result, requestUrl.toString(), now);
}

function feedResponse(c: AppContext, result: FeedResult, selfUrl: string, now: number): Response {
  if (!result.snapshot) {
    const retrySeconds = retryAfterSeconds(result.nextRefreshAt, now);
    if (result.missingKey || result.rateLimited) {
      const message = result.missingKey
        ? "未配置 BRAVE_API_KEY"
        : `Brave Search 每 12 小时最多请求 1 次，请在 ${retrySeconds} 秒后重试。`;
      return c.text(message, 503, {
        "Cache-Control": "no-store",
        "Retry-After": String(retrySeconds),
      });
    }
    return c.text(result.error ?? "暂时无法获取新闻", 502, { "Cache-Control": "no-store" });
  }

  return c.body(renderRss(result.snapshot, selfUrl, { stale: result.stale }), 200, {
    "Content-Type": "application/rss+xml; charset=utf-8",
    "Cache-Control": "public, max-age=600",
    "X-Feed-Fetched-At": result.snapshot.fetchedAt,
    "X-Feed-Cache": result.fetchedNow ? "miss" : "hit",
    "X-Feed-Stale": result.stale ? "1" : "0",
  });
}

function retryAfterSeconds(nextRefreshAt: number | null, now: number): number {
  const target = nextRefreshAt ?? now + BRAVE_INTERVAL_MS;
  return Math.max(1, Math.ceil((target - now) / 1000));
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
    await refreshScheduledFeed({
      kv: kvFromBinding(env.NEWS_CACHE),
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
