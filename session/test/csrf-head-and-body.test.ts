import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import { afterEach, expect, test } from "vitest";
import { guardFetchRoutes } from "../src/api/csrf.ts";
import { buildApp } from "../src/server.ts";

const ORIGIN = "http://localhost:4000";
const logger = createChassisLogger({ service: "web-session", write: () => {} });
let close: (() => Promise<void>) | undefined;
afterEach(async () => close?.());

async function app() {
  const a = await buildApp(logger, createLifecycle());
  close = () => a.close();
  guardFetchRoutes(a, ORIGIN);
  a.get("/auth/me", async () => ({ ok: "me" }));
  a.post("/auth/logout", async () => ({ ok: "logout" }));
  return a;
}

test("HEAD /auth/me (Fastify's automatic HEAD route) needs the custom header too", async () => {
  const a = await app();
  const res = await a.inject({ method: "HEAD", url: "/auth/me" });
  expect(res.statusCode).toBe(403);
  const ok = await a.inject({ method: "HEAD", url: "/auth/me", headers: { "x-setpiece-csrf": "1" } });
  expect(ok.statusCode).toBe(200);
});

test("the CSRF check runs before the body is read: a malformed JSON body without the header is 403, not 400", async () => {
  const a = await app();
  const res = await a.inject({
    method: "POST",
    url: "/auth/logout",
    headers: { origin: ORIGIN, "content-type": "application/json" },
    payload: "{not json",
  });
  expect(res.statusCode).toBe(403);
  expect(res.json()).toMatchObject({ code: "forbidden", detail: "csrf-header" });
  const evil = await a.inject({
    method: "POST",
    url: "/auth/logout",
    headers: { "x-setpiece-csrf": "1", origin: "https://evil.example", "content-type": "application/json" },
    payload: "{not json",
  });
  expect(evil.statusCode).toBe(403);
  expect(evil.json()).toMatchObject({ code: "forbidden", detail: "origin" });
});
