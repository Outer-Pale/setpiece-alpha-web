import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, test } from "vitest";
import { guardFetchRoutes } from "../src/api/csrf.ts";
import { forwardRoutes } from "../src/api/forward.ts";
import { buildApp } from "../src/server.ts";
import { fakeKong } from "./fixtures/fake-kong.ts";

const ORIGIN = "http://localhost:4000";
const H = { "x-setpiece-csrf": "1", origin: ORIGIN, cookie: "sid=good" };
let kong: Awaited<ReturnType<typeof fakeKong>>;
let app: FastifyInstance;
let base: string;

beforeEach(async () => {
  kong = await fakeKong();
  app = await buildApp(createChassisLogger({ service: "web-session", write: () => {} }), createLifecycle());
  guardFetchRoutes(app, ORIGIN);
  forwardRoutes(app, { kongUrl: kong.url, tokenFor: async () => "tok-A", timeoutMs: 1000 });
  base = await app.listen({ port: 0, host: "127.0.0.1" });
});
afterEach(async () => {
  await app.close();
  await kong.close();
});

test("a DELETE with If-Match and no body reaches Kong, and Kong's 204 comes back", async () => {
  kong.answer((_req, res) => {
    res.writeHead(204).end();
  });
  const res = await fetch(`${base}/api/v1/examples/abc`, { method: "DELETE", headers: { ...H, "if-match": '"4"' } });
  expect(res.status).toBe(204);
  expect(kong.seen).toHaveLength(1);
  const s = kong.seen[0]!;
  expect(s.method).toBe("DELETE");
  expect(s.url).toBe("/v1/examples/abc");
  expect(s.headers["if-match"]).toBe('"4"');
  expect(s.headers["authorization"]).toBe("Bearer tok-A");
  expect(s.body.length).toBe(0);
});

test("a binary request body and a binary response body pass through byte for byte", async () => {
  const sent = Buffer.from([0xff, 0x00, 0xfe, 0x80, 0x0a, 0xc3, 0x28]);
  const back = Buffer.from([0x00, 0xff, 0x81, 0xc0]);
  kong.answer((_req, res) => {
    res.writeHead(200, { "content-type": "application/octet-stream" }).end(back);
  });
  const res = await fetch(`${base}/api/v1/files/x`, {
    method: "PUT",
    headers: { ...H, "content-type": "application/octet-stream" },
    body: sent,
  });
  expect(res.status).toBe(200);
  expect(Buffer.from(await res.arrayBuffer()).equals(back)).toBe(true);
  expect(kong.seen[0]!.body.equals(sent)).toBe(true);
});
