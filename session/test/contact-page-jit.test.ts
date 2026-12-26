import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test } from "vitest";
import { CSP } from "../src/headers.ts";
import { buildApp } from "../src/server.ts";
import { serveWeb } from "../src/static.ts";

// Independent tests for plan 1.10 (jit): how the page with the contact in it is served, next to the plain file.
const PAGES = ["/", "/index.html", "/examples/123"];
const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

function dist(): string {
  const root = mkdtempSync(join(tmpdir(), "web-dist-"));
  mkdirSync(join(root, "assets"));
  writeFileSync(join(root, "index.html"), "<!doctype html><html><head><title>alpha</title></head><body></body></html>");
  writeFileSync(join(root, "assets", "index-abc123.js"), "console.log(1)");
  return root;
}

async function app(root: string, contact: string) {
  const a = await buildApp(createChassisLogger({ service: "web-session", write: () => {} }), createLifecycle());
  await serveWeb(a, root, contact);
  apps.push(a);
  return a;
}

test("jit 1.10 contact-head: with a contact set, HEAD answers as GET does, and the page keeps the security headers", async () => {
  const origin = await (await app(dist(), "Zoë Lee")).listen({ port: 0, host: "127.0.0.1" });
  for (const path of PAGES) {
    const get = await fetch(origin + path);
    const head = await fetch(origin + path, { method: "HEAD" });
    const body = await get.arrayBuffer();
    expect(head.status, path).toBe(200);
    // Counted in bytes: the contact has a letter of two bytes.
    expect(get.headers.get("content-length"), path).toBe(String(body.byteLength));
    for (const name of ["content-type", "cache-control", "content-length", "content-security-policy"]) {
      expect(head.headers.get(name), `${path} ${name}`).toBe(get.headers.get(name));
    }
    expect(get.headers.get("content-security-policy"), path).toBe(CSP);
    expect(get.headers.get("x-content-type-options"), path).toBe("nosniff");
    expect(get.headers.get("referrer-policy"), path).toBe("no-referrer");
  }
  expect((await fetch(`${origin}/api/nope`, { method: "HEAD" })).status).toBe(404);
  expect((await fetch(`${origin}/examples/123`, { method: "POST" })).status).toBe(404);
});

test("jit 1.10 contact-stale: a browser that kept the page from before the contact was set, or changed, gets the new one", async () => {
  const root = dist();
  let kept = (await (await app(root, "")).inject("/")).headers;
  for (const contact of ["Sam Lee", "Kim Ray"]) {
    const a = await app(root, contact);
    const headers: Record<string, string> = {};
    if (kept.etag !== undefined) headers["if-none-match"] = String(kept.etag);
    if (kept["last-modified"] !== undefined) headers["if-modified-since"] = String(kept["last-modified"]);
    for (const url of PAGES) {
      const res = await a.inject({ url, headers });
      expect(res.statusCode, `${contact} ${url}`).toBe(200);
      expect(res.body, `${contact} ${url}`).toContain(`content="${contact}"`);
    }
    kept = (await a.inject("/")).headers;
  }
});

test("jit 1.10 no-contact-unchanged: with no contact the page is the file itself, and an unchanged one still answers 304", async () => {
  const root = dist();
  const a = await app(root, "");
  for (const url of PAGES) {
    const res = await a.inject(url);
    expect(res.statusCode, url).toBe(200);
    expect(res.body, url).toBe(readFileSync(join(root, "index.html"), "utf8"));
    expect(res.headers["cache-control"], url).toBe("no-cache");
    expect(res.headers.etag, url).toBeTruthy();
    const again = await a.inject({ url, headers: { "if-none-match": String(res.headers.etag) } });
    expect(again.statusCode, url).toBe(304);
  }
});
