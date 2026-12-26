import { request as httpRequest } from "node:http";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { afterEach, beforeEach, expect, test } from "vitest";
import { guardFetchRoutes } from "../src/api/csrf.ts";
import { forwardRoutes, type TokenFor } from "../src/api/forward.ts";
import { buildApp } from "../src/server.ts";
import { fakeKong } from "./fixtures/fake-kong.ts";

const ORIGIN = "http://localhost:4000";
const CSRF = { "x-setpiece-csrf": "1" };
let kong: Awaited<ReturnType<typeof fakeKong>>;
let app: FastifyInstance;
let base: string;
let lines: string[];

/** sid=good has a token, sid=down can't get one now, anything else has no session. */
const tokenFor: TokenFor = async (request: FastifyRequest) => {
  const cookie = request.headers.cookie ?? "";
  if (cookie.includes("sid=good")) return "tok-A";
  if (cookie.includes("sid=down")) return "unavailable";
  return "lapsed";
};

async function start(kongUrl: string, timeoutMs = 300) {
  lines = [];
  const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
  app = await buildApp(logger, createLifecycle());
  guardFetchRoutes(app, ORIGIN);
  forwardRoutes(app, { kongUrl, tokenFor, timeoutMs });
  base = await app.listen({ port: 0, host: "127.0.0.1" });
}

beforeEach(async () => {
  kong = await fakeKong();
  await start(kong.url);
});
afterEach(async () => {
  await app.close();
  await kong.close();
});

/** A request sent byte for byte, so the path reaches the helper exactly as written (fetch would normalise it). */
function raw(path: string, headers: Record<string, string>): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = httpRequest(`${base}/`, { path, headers }, (res) => {
      let body = "";
      res.on("data", (c: Buffer) => (body += c.toString()));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("only Kong's kept headers go upstream, with the session's token; no cookie, tenant or identity header, and the connection's address", async () => {
  const res = await fetch(`${base}/api/v1/examples`, {
    headers: {
      ...CSRF,
      cookie: "sid=good",
      "x-tenant-id": "t2",
      "x-chassis-internal-token": "forged",
      "x-forwarded-for": "1.2.3.4",
      authorization: "Bearer evil",
      accept: "application/json",
    },
  });
  expect(res.status).toBe(200);
  expect(await res.json()).toEqual({ items: [] });
  expect(kong.seen).toHaveLength(1);
  const h = kong.seen[0]!.headers;
  expect(h["authorization"]).toBe("Bearer tok-A");
  expect(h["accept"]).toBe("application/json");
  expect(h["x-forwarded-for"]).toBe("127.0.0.1");
  for (const name of ["cookie", "x-tenant-id", "x-chassis-internal-token", "x-setpiece-csrf"]) {
    expect(h[name]).toBeUndefined();
  }
});

test("method, If-Match, Idempotency-Key and the body bytes arrive unchanged", async () => {
  const body = '{"name": "Renamed",  "n":1}';
  await fetch(`${base}/api/v1/examples/abc`, {
    method: "PATCH",
    headers: { ...CSRF, origin: ORIGIN, cookie: "sid=good", "content-type": "application/json", "if-match": '"3"', "idempotency-key": "k1" },
    body,
  });
  const s = kong.seen[0]!;
  expect(s.method).toBe("PATCH");
  expect(s.url).toBe("/v1/examples/abc");
  expect(s.headers["if-match"]).toBe('"3"');
  expect(s.headers["idempotency-key"]).toBe("k1");
  expect(s.headers["content-type"]).toBe("application/json");
  expect(s.body.toString()).toBe(body);
});

test("a body that isn't JSON is forwarded as bytes, not parsed", async () => {
  await fetch(`${base}/api/v1/examples`, {
    method: "POST",
    headers: { ...CSRF, origin: ORIGIN, cookie: "sid=good", "content-type": "text/plain" },
    body: "not json {",
  });
  expect(kong.seen[0]!.body.toString()).toBe("not json {");
});

test("the query string is passed unchanged", async () => {
  await fetch(`${base}/api/v1/examples?limit=5&cursor=a%2Bb`, { headers: { ...CSRF, cookie: "sid=good" } });
  expect(kong.seen[0]!.url).toBe("/v1/examples?limit=5&cursor=a%2Bb");
});

test("status, body, ETag and Location (with /api in front) come back; Set-Cookie, WWW-Authenticate and others don't", async () => {
  kong.answer((_req, res) => {
    res
      .writeHead(201, {
        "content-type": "application/json",
        etag: '"1"',
        location: "/v1/examples/abc",
        "set-cookie": "x=1",
        "www-authenticate": "Bearer",
        "x-other": "y",
      })
      .end('{"id":"abc"}');
  });
  const res = await fetch(`${base}/api/v1/examples`, {
    method: "POST",
    headers: { ...CSRF, origin: ORIGIN, cookie: "sid=good", "content-type": "application/json", "idempotency-key": "k" },
    body: "{}",
  });
  expect(res.status).toBe(201);
  expect(res.headers.get("etag")).toBe('"1"');
  expect(res.headers.get("location")).toBe("/api/v1/examples/abc");
  expect(res.headers.get("content-type")).toBe("application/json");
  expect(res.headers.get("set-cookie")).toBeNull();
  expect(res.headers.get("www-authenticate")).toBeNull();
  expect(res.headers.get("x-other")).toBeNull();
  expect(await res.json()).toEqual({ id: "abc" });
});

test("Kong's 401 gets one repeat with a forced token, then is passed on without WWW-Authenticate (OP-436)", async () => {
  kong.answer((_req, res) => {
    res
      .writeHead(401, { "content-type": "application/problem+json", "www-authenticate": 'Bearer realm="setpiece"' })
      .end('{"status":401,"code":"unauthenticated"}');
  });
  const res = await fetch(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie: "sid=good" } });
  expect(res.status).toBe(401);
  expect(res.headers.get("www-authenticate")).toBeNull();
  expect(await res.json()).toEqual({ status: 401, code: "unauthenticated" });
  expect(kong.seen).toHaveLength(2);
});

test("Kong's 429 keeps its Retry-After", async () => {
  kong.answer((_req, res) => {
    res.writeHead(429, { "content-type": "application/json", "retry-after": "7" }).end('{"message":"API rate limit exceeded"}');
  });
  const res = await fetch(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie: "sid=good" } });
  expect(res.status).toBe(429);
  expect(res.headers.get("retry-after")).toBe("7");
});

test("a POST without the custom header, or from another Origin, is 403 and Kong sees nothing", async () => {
  const post = (headers: Record<string, string>) =>
    fetch(`${base}/api/v1/examples`, { method: "POST", headers: { cookie: "sid=good", ...headers }, body: "{}" });
  const noHeader = await post({ origin: ORIGIN });
  expect(noHeader.status).toBe(403);
  expect(await noHeader.json()).toMatchObject({ code: "forbidden", detail: "csrf-header" });
  const evil = await post({ ...CSRF, origin: "https://evil.example" });
  expect(evil.status).toBe(403);
  expect(await evil.json()).toMatchObject({ code: "forbidden", detail: "origin" });
  expect(kong.seen).toHaveLength(0);
});

test("a GET without the custom header is 403 too, and Kong sees nothing", async () => {
  const res = await fetch(`${base}/api/v1/examples`, { headers: { cookie: "sid=good" } });
  expect(res.status).toBe(403);
  expect(kong.seen).toHaveLength(0);
});

test("no session is 401 unauthenticated without calling Kong", async () => {
  const res = await fetch(`${base}/api/v1/examples`, { headers: CSRF });
  expect(res.status).toBe(401);
  expect(res.headers.get("content-type")).toContain("application/problem+json");
  expect(await res.json()).toMatchObject({ status: 401, code: "unauthenticated" });
  expect(kong.seen).toHaveLength(0);
});

test("a token that can't be had now is 503 unavailable, retryable, without calling Kong", async () => {
  const res = await fetch(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie: "sid=down" } });
  expect(res.status).toBe(503);
  expect(await res.json()).toMatchObject({ code: "unavailable", retryable: true });
  expect(kong.seen).toHaveLength(0);
});

test("only paths under /v1/ reach Kong, judged after the URL is resolved", async () => {
  for (const path of [
    "/api/realms/setpiece/protocol/openid-connect/userinfo",
    "/api/v1/../realms/setpiece",
    "/api/v1/%2e%2e/realms/setpiece",
    "/api/v1/%2E%2E/realms/setpiece",
    "/api//evil.example/v1/x",
    "/api/v1\\..\\realms",
    "/api/v1/examples%2F..%2F..%2Frealms",
    "/api/v1",
  ]) {
    const res = await raw(path, { ...CSRF, cookie: "sid=good" });
    expect(res.status, path).toBe(404);
    expect(JSON.parse(res.body), path).toMatchObject({ code: "not-found" });
  }
  expect(kong.seen).toHaveLength(0);
});

test("a Kong that never answers is 504 gateway-timeout, retryable, within the timeout", async () => {
  kong.answer(() => {});
  const t0 = Date.now();
  const res = await fetch(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie: "sid=good" } });
  expect(Date.now() - t0).toBeLessThan(1000);
  expect(res.status).toBe(504);
  expect(await res.json()).toMatchObject({ code: "gateway-timeout", retryable: true });
  expect(kong.seen).toHaveLength(1);
});

test("a Kong that can't be reached is 503 unavailable, retryable", async () => {
  const closed = kong.url;
  await app.close();
  await kong.close();
  kong = await fakeKong();
  await start(closed);
  const res = await fetch(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie: "sid=good" } });
  expect(res.status).toBe(503);
  expect(await res.json()).toMatchObject({ code: "unavailable", retryable: true });
});

test("no log line carries the token, the cookie, the query or a refused header value", async () => {
  await fetch(`${base}/api/v1/examples?cursor=s3cret-cursor`, { headers: { ...CSRF, cookie: "sid=good", authorization: "Bearer evil" } });
  kong.answer(() => {});
  await fetch(`${base}/api/v1/examples?cursor=s3cret-cursor`, { headers: { ...CSRF, cookie: "sid=good" } });
  const all = lines.join("");
  expect(lines.length).toBeGreaterThan(0);
  for (const secret of ["tok-A", "sid=good", "s3cret-cursor", "evil"]) expect(all).not.toContain(secret);
});

test("a forward in flight finishes before close() resolves", async () => {
  kong.answer((_req, res) => {
    setTimeout(() => res.writeHead(200, { "content-type": "application/json" }).end("{}"), 200);
  });
  const pending = fetch(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie: "sid=good" } });
  await new Promise((r) => setTimeout(r, 50));
  const closing = app.close();
  expect((await pending).status).toBe(200);
  // As server.ts's drain does: close() leaves a keep-alive connection that went idle after it started.
  app.server.closeIdleConnections();
  await closing;
});

test("the repeat after an edge refusal gets only what is left of the one timeout budget (OP-436)", async () => {
  let n = 0;
  kong.answer((_req, res) => {
    n += 1;
    if (n === 1) {
      setTimeout(() => {
        res
          .writeHead(401, { "content-type": "application/problem+json", "www-authenticate": 'Bearer realm="setpiece"' })
          .end('{"status":401,"code":"unauthenticated"}');
      }, 200);
    }
    // The repeat never answers.
  });
  const started = Date.now();
  const res = await fetch(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie: "sid=good" } });
  const took = Date.now() - started;
  expect(res.status).toBe(504);
  expect(kong.seen).toHaveLength(2);
  // timeoutMs is 300: one budget, not 200 ms plus a fresh 300 ms.
  expect(took).toBeLessThan(450);
});

test("every /api answer is no-store, whatever Kong says, so no person's data stays in the browser's cache (OP-439)", async () => {
  kong.answer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "public, max-age=3600" }).end('{"items":[]}');
  });
  const ok = await fetch(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie: "sid=good" } });
  expect(ok.status).toBe(200);
  expect(ok.headers.get("cache-control")).toBe("no-store");
  const lapsed = await fetch(`${base}/api/v1/examples`, { headers: CSRF });
  expect(lapsed.status).toBe(401);
  expect(lapsed.headers.get("cache-control")).toBe("no-store");
});
