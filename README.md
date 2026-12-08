# 量子新闻 RSS

用 Brave News Search 生成 RSS。服务跑在 Cloudflare Workers 上，由 Hono 提供接口，新闻列表缓存在 KV。

全站任意 24 小时最多向 Brave 发起 **2 次**新闻搜索，且两次至少间隔 12 小时。这个额度由 Durable Object 串行裁定，重叠的请求和定时任务不能各打一次。定时任务在每天 00:00 和 12:00（UTC）刷新最近一次已经成功缓存的订阅；没有拿到结果的关键词请求不会改写这个目标。请求本身只在缓存缺失或已超过 12 小时、且额度还没用掉时才会调用 Brave。

## 本地运行

```bash
npm install
cp .dev.vars.example .dev.vars
```

把 Brave Search API key 写入 `.dev.vars` 的 `BRAVE_API_KEY`，然后：

```bash
npm run dev
```

订阅地址：

- https://quantum-news.qubitlab.cc/feed
- http://127.0.0.1:8787/feed
- http://127.0.0.1:8787/feed.xml
- http://127.0.0.1:8787/rss

本地开发使用本机 KV，限流计数和生产环境是分开的。Brave 的配额跟生产共用同一把 key，所以不要反复清空本地缓存来刷接口。

## 查询参数

不带参数时使用 `wrangler.jsonc` 里的默认值：关键词为量子科技、量子计算、量子加密、量子探测、量子测量、量子安全、量智融合等中文词的 `OR` 组合，搜索语言 `zh-hans`，界面语言 `zh-CN`，地区 `CN`，新鲜度 `pw`（7 天）。RSS 从 KV 读出，默认按发布时间从新到旧，输出 20 条。

| 参数 | 别名 | 说明 |
| --- | --- | --- |
| `q` | `query`、`keywords` | 关键词，最长 400 字符、50 个词。会切换缓存 |
| `search_lang` | `lang` | Brave 搜索语言，如 `en`、`zh-hans` |
| `ui_lang` | | 界面语言，如 `en-US`、`zh-CN` |
| `country` | | 国家代码，或 `ALL` |
| `freshness` | | `pd`、`pw`、`pm`、`py`，或 `YYYY-MM-DDtoYYYY-MM-DD` |
| `safesearch` | | `off`、`moderate`、`strict` |
| `sort` | `order` | `newest`（默认）、`oldest`、`relevance`。只影响输出顺序 |
| `count` | `limit` | RSS 输出条数，1 到 100，默认 20。只影响输出条数 |

```text
/feed.xml?sort=newest&count=10
/feed.xml?q=量子计算&lang=zh-hans&ui_lang=zh-CN&country=CN&freshness=pd
```

Brave 的检索结果会先去重并写入 KV，当次 RSS 使用刚写入的结果，之后的请求再从 KV 读取。`sort` 和 `count` 只决定怎么读缓存，不会单独触发 Brave。关键词、语言、地区、新鲜度和安全搜索会各自缓存。同一链接只保留一条；单个缓存超过 200 条时删除最旧的条目。额度用完时，已有缓存继续返回，并标上 `X-Feed-Stale`；还没有缓存则返回 `503` 和 `Retry-After`。

RSS 包含标题、链接、摘要、`pubDate`，以及 `media:thumbnail` / `media:content`。摘要里也会放一张缩略图，方便只渲染描述的阅读器。

## 部署

KV namespace `quantum-news-crawler` 已经绑定到 `NEWS_CACHE`。生产密钥不要写进仓库。

用 Cloudflare Workers Builds 连接这个仓库，监听分支 `master`。构建命令用 `npm install`，部署命令用 `npm run deploy`，这样会用上 `package.json` 里固定的 wrangler 4.171.1。

第一次部署时 Worker 还不存在。部署成功后，到该 Worker 的 Settings → Variables and Secrets 添加运行时密钥 `BRAVE_API_KEY`。之后的自动部署会保留这把密钥。Builds 里的构建变量只在构建过程中可见，写在那里不会成为 Worker 的运行时密钥。

密钥加上之前，`/feed.xml` 返回 503，不会请求 Brave。

## 检查

```bash
npm test
npm run typecheck
```
