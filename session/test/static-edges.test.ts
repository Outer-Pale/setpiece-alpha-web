import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { CSP } from "../src/headers.ts";
import { buildApp } from "../src/server.ts";
import { serveWeb } from "../src/static.ts";

const SECRET = "s3cret-outside-root";
let close: (() => Promise<void>) | undefined;
afterEach(async () => {
  await close?.();
  close = undefined;
});

/** A stand-in for web/dist inside `parent`, with a secret file beside it (outside the root) and a dotfile in it. */
function dist(parent = mkdtempSync(join(tmpdir(), "web-parent-"))): string {
  writeFileSync(join(parent, "secret.txt"), SECRET);
  const root = join(parent, "public");
  mkdirSync(join(root, "assets"), { recursive: true });
  writeFileSync(join(root, "index.html"), "<!doctype html><title>alpha</title>");
  writeFileSync(join(root, "assets", "index-abc123.js"), "console.log(1)");
  writeFileSync(join(root, ".env"), `TOKEN=${SECRET}`);
  return root;
}

async function app(options: { root?: string; lines?: string[]; routes?: (a: Awaited<ReturnType<typeof buildApp>>) => void } = {}) {
  const logger = createChassisLogger({ service: "web-session", write: (l) => options.lines?.push(l) });
  const a = await buildApp(logger, createLifecycle());
  options.routes?.(a);
  await serveWeb(a, options.root ?? dist());
  close = () => a.close();
  return a;
}

test("path traversal never serves a file outside the root", async () => {
  const a = await app();
  for (const url of [
    "/../secret.txt",
    "/..%2fsecret.txt",
    "/%2e%2e/secret.txt",
    "/%2e%2e%2fsecret.txt",
    "/assets/..%2f..%2fsecret.txt",
    "/assets/%2e%2e/%2e%2e/secret.txt",
    "/examples/..%2f..%2f..%2fsecret.txt",
  ]) {
    const res = await a.inject(url);
    expect(res.body, url).not.toContain(SECRET);
  }
});

test("a dotfile in the root is never served", async () => {
  const res = await (await app()).inject("/.env");
  expect(res.body).not.toContain(SECRET);
});

test("the security headers are on the 404 Problem and on a 500 from a failing route", async () => {
  const a = await app({
    routes: (x) =>
      x.get("/api/boom", async () => {
        throw new Error("boom");
      }),
  });
  const missing = await a.inject("/api/nope");
  expect(missing.statusCode).toBe(404);
  expect(missing.headers["content-security-policy"]).toBe(CSP);
  expect(missing.headers["x-content-type-options"]).toBe("nosniff");
  const failed = await a.inject("/api/boom");
  expect(failed.statusCode).toBe(500);
  expect(failed.headers["content-security-policy"]).toBe(CSP);
  expect(failed.headers["x-content-type-options"]).toBe("nosniff");
  expect(failed.headers["referrer-policy"]).toBe("no-referrer");
});

test("the helper's own /api and /auth routes still answer, and query strings do not change the fallback", async () => {
  const a = await app({
    routes: (x) => {
      x.get("/api/me", async () => ({ who: "me" }));
      x.get("/auth/callback", async () => ({ cb: true }));
    },
  });
  const me = await a.inject("/api/me");
  expect(me.statusCode).toBe(200);
  expect(me.json()).toEqual({ who: "me" });
  const cb = await a.inject("/auth/callback?code=c0de&state=s7ate");
  expect(cb.statusCode).toBe(200);
  expect(cb.json()).toEqual({ cb: true });
  for (const url of ["/api/nope?x=1", "/auth/nope?code=c0de", "/api", "/auth?x=1", "/api/"]) {
    const res = await a.inject(url);
    expect(res.statusCode, url).toBe(404);
    expect(res.body, url).not.toContain("<title>alpha</title>");
  }
  const page = await a.inject("/examples/123?tab=2");
  expect(page.statusCode).toBe(200);
  expect(page.body).toContain("<title>alpha</title>");
  // A path that only starts with the letters of a helper prefix is the app's own route.
  const apiary = await a.inject("/apiary");
  expect(apiary.statusCode).toBe(200);
  expect(apiary.body).toContain("<title>alpha</title>");
});

test("HEAD on an app path gets the page's headers; HEAD on /api gets 404", async () => {
  const a = await app();
  const page = await a.inject({ method: "HEAD", url: "/examples/123" });
  expect(page.statusCode).toBe(200);
  expect(page.headers["content-type"]).toMatch(/^text\/html/);
  expect(page.headers["cache-control"]).toBe("no-cache");
  const api = await a.inject({ method: "HEAD", url: "/api/nope" });
  expect(api.statusCode).toBe(404);
});

test("index.html stays uncached even when the root's own path contains an assets folder", async () => {
  const parent = join(mkdtempSync(join(tmpdir(), "web-")), "assets", "checkout");
  mkdirSync(parent, { recursive: true });
  const a = await app({ root: dist(parent) });
  for (const url of ["/", "/index.html", "/examples/123"]) {
    const res = await a.inject(url);
    expect(res.statusCode, url).toBe(200);
    expect(res.headers["cache-control"], url).toBe("no-cache");
  }
  const asset = await a.inject("/assets/index-abc123.js");
  expect(asset.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
});

test("serving pages and assets logs the path only: no query string, no Fastify request log", async () => {
  const lines: string[] = [];
  const a = await app({ lines });
  await a.inject("/examples/123?code=c0de-value&state=s7ate");
  await a.inject("/assets/index-abc123.js?v=c0de-value");
  await a.inject("/api/nope?code=c0de-value");
  await a.close();
  close = undefined;
  const all = lines.join("");
  expect(all).not.toContain("c0de-value");
  expect(all).not.toContain("s7ate");
  const records = lines.map((l) => JSON.parse(l) as Record<string, unknown>);
  expect(records.filter((r) => r["msg"] === "incoming request")).toHaveLength(0);
  expect(records.filter((r) => r["msg"] === "request completed")).toHaveLength(3);
});
