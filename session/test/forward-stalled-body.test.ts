import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, test } from "vitest";
import { guardFetchRoutes } from "../src/api/csrf.ts";
import { forwardRoutes } from "../src/api/forward.ts";
import { buildApp } from "../src/server.ts";
import { fakeKong } from "./fixtures/fake-kong.ts";

const ORIGIN = "http://localhost:4000";
let kong: Awaited<ReturnType<typeof fakeKong>>;
let app: FastifyInstance;
let base: string;

beforeEach(async () => {
  kong = await fakeKong();
  app = await buildApp(createChassisLogger({ service: "web-session", write: () => {} }), createLifecycle());
  guardFetchRoutes(app, ORIGIN);
  forwardRoutes(app, { kongUrl: kong.url, tokenFor: async () => "tok-A", timeoutMs: 300 });
  base = await app.listen({ port: 0, host: "127.0.0.1" });
});
afterEach(async () => {
  await app.close();
  await kong.close();
});

test("Kong that sends its status and headers but stalls the body is 504 gateway-timeout, not a partial 200", async () => {
  kong.answer((_req, res) => {
    res.writeHead(200, { "content-type": "application/json", etag: '"9"' });
    res.write('{"items":[');
  });
  const t0 = Date.now();
  const res = await fetch(`${base}/api/v1/examples`, { headers: { "x-setpiece-csrf": "1", cookie: "sid=good" } });
  expect(Date.now() - t0).toBeLessThan(2000);
  expect(res.status).toBe(504);
  expect(res.headers.get("etag")).toBeNull();
  expect(await res.json()).toMatchObject({ code: "gateway-timeout", retryable: true });
  expect(kong.seen).toHaveLength(1);
});
