# 量子新闻 RSS

用 Brave News Search 生成 RSS。服务跑在 Cloudflare Workers 上，由 Hono 提供接口，新闻列表缓存在 KV。

全站每 12 小时最多向 Brave 发起 **1 次**新闻搜索。定时任务在每天 00:00 和 12:00（UTC）刷新最近一次被请求的订阅；请求本身只在缓存缺失或已超过 12 小时、且这 12 小时额度还没用掉时才会调用 Brave。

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

- http://127.0.0.1:8787/feed.xml
- http://127.0.0.1:8787/rss

本地开发使用本机 KV，限流计数和生产环境是分开的。Brave 的配额跟生产共用同一把 key，所以不要反复清空本地缓存来刷接口。

## 查询参数

不带参数时使用 `wrangler.jsonc` 里的默认值：关键词为量子科技、量子计算、量子加密等中文词的 `OR` 组合，搜索语言 `zh-hans`，界面语言 `zh-CN`，地区 `CN`，新鲜度 `pw`（7 天）。RSS 从 KV 读出，默认按发布时间从新到旧，输出 20 条。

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

Brave 的检索结果会先去重并写入 KV，RSS 再从这份缓存生成。`sort` 和 `count` 只决定怎么读缓存，不会单独触发 Brave。关键词、语言、地区、新鲜度和安全搜索会各自缓存。同一链接只保留一条；单个缓存超过 200 条时删除最旧的条目。12 小时窗口内只有第一次真正缺缓存或过期的组合会打到 Brave，其余组合若已有缓存就继续返回旧结果，若还没有缓存则返回 `503` 和 `Retry-After`。

RSS 包含标题、链接、摘要、`pubDate`，以及 `media:thumbnail` / `media:content`。摘要里也会放一张缩略图，方便只渲染描述的阅读器。

## 部署

KV namespace `quantum-news-crawler` 已经绑定到 `NEWS_CACHE`。生产密钥不要写进仓库：

```bash
npx wrangler secret put BRAVE_API_KEY
npm run deploy
```

在 Cloudflare Workers Builds 里连接这个仓库即可自动部署。构建命令用 `npm install`，部署命令用 `npm run deploy`。`BRAVE_API_KEY` 仍需要先在该 Worker 上设置好。

## 检查

```bash
npm test
npm run typecheck
```
