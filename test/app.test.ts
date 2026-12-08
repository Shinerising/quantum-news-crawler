import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { createMemoryKv, testBindings, testContext } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("worker routes", () => {
  it("describes the feed without calling Brave", async () => {
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    const response = await worker.fetch(
      new Request("http://127.0.0.1/"),
      testBindings(createMemoryKv()),
      testContext(),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      feed: "/feed",
      limit: expect.stringContaining("12 小时"),
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns RSS from one Brave call and blocks a second subscription", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      results: [
        {
          title: "Quantum leap",
          url: "https://news.example/story",
          description: "A summary",
          thumbnail: { src: "https://img.example/t.jpg" },
        },
      ],
    })));
    vi.stubGlobal("fetch", fetchImpl);
    const env = testBindings(createMemoryKv());
    const ctx = testContext();

    const feed = await worker.fetch(new Request("http://127.0.0.1/feed.xml"), env, ctx);
    const alias = await worker.fetch(new Request("https://quantum-news.qubitlab.cc/feed"), env, ctx);
    const cached = await worker.fetch(new Request("http://127.0.0.1/rss"), env, ctx);
    const blocked = await worker.fetch(new Request("http://127.0.0.1/rss.xml?q=photonics"), env, ctx);
    const xml = await feed.text();

    expect(feed.status).toBe(200);
    expect(feed.headers.get("content-type")).toContain("application/rss+xml");
    expect(feed.headers.get("x-feed-cache")).toBe("miss");
    expect(xml).toContain("<title>Quantum leap</title>");
    expect(xml).toContain(`<media:thumbnail url="https://img.example/t.jpg"/>`);
    expect(xml).toContain("A summary");
    expect(alias.status).toBe(200);
    expect(alias.headers.get("content-type")).toContain("application/rss+xml");
    expect(alias.headers.get("x-feed-cache")).toBe("hit");
    expect(await alias.text()).toContain("<title>Quantum leap</title>");
    expect(cached.status).toBe(200);
    expect(cached.headers.get("x-feed-cache")).toBe("hit");
    expect(blocked.status).toBe(503);
    expect(blocked.headers.get("retry-after")).toBeTruthy();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("applies sort and count without another Brave call", async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({
      results: [
        { title: "Later", url: "https://news.example/later", description: "later", page_age: "2026-12-08T00:00:00Z" },
        { title: "Earlier", url: "https://news.example/earlier", description: "earlier", page_age: "2026-12-01T00:00:00Z" },
      ],
    })));
    vi.stubGlobal("fetch", fetchImpl);
    const env = testBindings(createMemoryKv());
    const ctx = testContext();

    const fetched = await worker.fetch(new Request("http://127.0.0.1/feed.xml"), env, ctx);
    const viewed = await worker.fetch(
      new Request("http://127.0.0.1/feed.xml?sort=oldest&count=1"),
      env,
      ctx,
    );
    const fetchedXml = await fetched.text();
    const xml = await viewed.text();

    expect(fetched.headers.get("x-feed-cache")).toBe("miss");
    expect(fetched.headers.get("x-feed-sort")).toBe("newest");
    expect(fetched.headers.get("x-feed-count")).toBe("2");
    expect(fetchedXml.indexOf("<title>Later</title>")).toBeLessThan(fetchedXml.indexOf("<title>Earlier</title>"));
    expect(viewed.status).toBe(200);
    expect(viewed.headers.get("x-feed-cache")).toBe("hit");
    expect(viewed.headers.get("x-feed-sort")).toBe("oldest");
    expect(viewed.headers.get("x-feed-count")).toBe("1");
    expect(xml).toContain("<title>Earlier</title>");
    expect(xml).not.toContain("<title>Later</title>");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("rejects an unknown language before calling Brave", async () => {
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    const response = await worker.fetch(
      new Request("http://127.0.0.1/feed.xml?lang=zz"),
      testBindings(createMemoryKv()),
      testContext(),
    );
    expect(response.status).toBe(400);
    expect(await response.text()).toContain("zz");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("does not call Brave when the secret is missing", async () => {
    const fetchImpl = vi.fn();
    vi.stubGlobal("fetch", fetchImpl);
    const response = await worker.fetch(
      new Request("http://127.0.0.1/feed.xml"),
      testBindings(createMemoryKv(), ""),
      testContext(),
    );
    expect(response.status).toBe(503);
    expect(await response.text()).toContain("BRAVE_API_KEY");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
