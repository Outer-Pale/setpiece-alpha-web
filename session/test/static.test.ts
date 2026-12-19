import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { CSP as WEB_CSP } from "../../web/csp.ts";
import { CSP } from "../src/headers.ts";
import { buildApp } from "../src/server.ts";
import { serveWeb } from "../src/static.ts";

const logger = createChassisLogger({ service: "web-session", write: () => {} });
let close: (() => Promise<void>) | undefined;
afterEach(async () => close?.());

/** A stand-in for web/dist: index.html and one hashed asset. */
function dist(): string {
  const root = mkdtempSync(join(tmpdir(), "web-dist-"));
  mkdirSync(join(root, "assets"));
  writeFileSync(join(root, "index.html"), "<!doctype html><title>alpha</title>");
  writeFileSync(join(root, "assets", "index-abc123.js"), "console.log(1)");
  return root;
}

async function app() {
  const a = await buildApp(logger, createLifecycle());
  await serveWeb(a, dist());
  close = () => a.close();
  return a;
}

test("the helper's CSP is the one vite preview sends (web/csp.ts)", () => {
  expect(CSP).toBe(WEB_CSP);
});

test("the page's CSP allows scripts from the same origin only: no inline, no eval", async () => {
  const res = await (await app()).inject("/");
  expect(res.statusCode).toBe(200);
  const csp = String(res.headers["content-security-policy"]);
  const scriptSrc = csp.split(";").map((d) => d.trim()).find((d) => d.startsWith("script-src"));
  expect(scriptSrc).toBe("script-src 'self'");
  expect(csp).not.toMatch(/unsafe-eval/);
  expect(scriptSrc).not.toMatch(/unsafe-inline/);
  expect(csp).toMatch(/frame-ancestors 'none'/);
  expect(res.headers["x-content-type-options"]).toBe("nosniff");
  expect(res.headers["referrer-policy"]).toBe("no-referrer");
});

test("index.html is not cached; a hashed asset is cached for a year", async () => {
  const a = await app();
  const page = await a.inject("/");
  expect(page.headers["cache-control"]).toBe("no-cache");
  expect(page.body).toContain("<title>alpha</title>");
  const asset = await a.inject("/assets/index-abc123.js");
  expect(asset.statusCode).toBe(200);
  expect(asset.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
  expect(asset.headers["content-security-policy"]).toBe(CSP);
});

test("an app path falls back to index.html, not cached", async () => {
  const res = await (await app()).inject("/examples/123");
  expect(res.statusCode).toBe(200);
  expect(res.headers["content-type"]).toMatch(/^text\/html/);
  expect(res.headers["cache-control"]).toBe("no-cache");
  expect(res.body).toContain("<title>alpha</title>");
});

test.each(["/api/nope", "/auth/nope", "/assets/missing.js"])("%s is a 404 Problem, not the page", async (path) => {
  const res = await (await app()).inject(path);
  expect(res.statusCode).toBe(404);
  expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/);
  expect(res.body).not.toContain("<title>alpha</title>");
});

test("a POST to an app path is a 404, not the page", async () => {
  const res = await (await app()).inject({ method: "POST", url: "/examples/123" });
  expect(res.statusCode).toBe(404);
});

test("the security headers are on the health routes too", async () => {
  const res = await (await app()).inject("/livez");
  expect(res.headers["content-security-policy"]).toBe(CSP);
  expect(res.headers["x-content-type-options"]).toBe("nosniff");
});
