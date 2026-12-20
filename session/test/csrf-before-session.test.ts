import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, test } from "vitest";
import { guardFetchRoutes } from "../src/api/csrf.ts";
import { forwardRoutes, type TokenFor } from "../src/api/forward.ts";
import { buildApp } from "../src/server.ts";
import { fakeKong } from "./fixtures/fake-kong.ts";

const ORIGIN = "http://localhost:4000";
let kong: Awaited<ReturnType<typeof fakeKong>>;
let app: FastifyInstance;
let base: string;
let lookups: number;

const tokenFor: TokenFor = async () => {
  lookups += 1;
  return "tok-A";
};

beforeEach(async () => {
  lookups = 0;
  kong = await fakeKong();
  app = await buildApp(createChassisLogger({ service: "web-session", write: () => {} }), createLifecycle());
  guardFetchRoutes(app, ORIGIN);
  forwardRoutes(app, { kongUrl: kong.url, tokenFor, timeoutMs: 300 });
  base = await app.listen({ port: 0, host: "127.0.0.1" });
});
afterEach(async () => {
  await app.close();
  await kong.close();
});

test("a request the CSRF check refuses never looks up the session's token", async () => {
  const refused = [
    fetch(`${base}/api/v1/examples`, { headers: { cookie: "sid=good" } }),
    fetch(`${base}/api/v1/examples`, { method: "POST", headers: { cookie: "sid=good", origin: ORIGIN }, body: "{}" }),
    fetch(`${base}/api/v1/examples`, {
      method: "POST",
      headers: { cookie: "sid=good", "x-setpiece-csrf": "1", origin: "https://evil.example" },
      body: "{}",
    }),
    fetch(`${base}/api/v1/examples/abc`, { method: "DELETE", headers: { cookie: "sid=good", "x-setpiece-csrf": "1" } }),
  ];
  for (const res of await Promise.all(refused)) expect(res.status).toBe(403);
  expect(lookups).toBe(0);
  expect(kong.seen).toHaveLength(0);
});
