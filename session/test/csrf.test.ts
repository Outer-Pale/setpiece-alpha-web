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
  a.post("/auth/other", async () => ({ ok: "other" }));
  a.post("/api/*", async () => ({ ok: "api" }));
  return a;
}

test("POST /auth/logout passes with the header and the helper's Origin", async () => {
  const res = await (await app()).inject({
    method: "POST",
    url: "/auth/logout",
    headers: { "x-setpiece-csrf": "1", origin: ORIGIN },
  });
  expect(res.statusCode).toBe(200);
});

test("POST /auth/logout without the header is 403 forbidden, detail csrf-header", async () => {
  const res = await (await app()).inject({ method: "POST", url: "/auth/logout", headers: { origin: ORIGIN } });
  expect(res.statusCode).toBe(403);
  expect(res.headers["content-type"]).toContain("application/problem+json");
  expect(res.json()).toMatchObject({ status: 403, code: "forbidden", detail: "csrf-header" });
});

test("POST with a foreign Origin, or none, is 403 forbidden, detail origin", async () => {
  const a = await app();
  for (const headers of [{ "x-setpiece-csrf": "1", origin: "https://evil.example" }, { "x-setpiece-csrf": "1" }]) {
    const res = await a.inject({ method: "POST", url: "/api/v1/examples", headers });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ code: "forbidden", detail: "origin" });
  }
});

test("GET /auth/me needs the header but no Origin", async () => {
  const a = await app();
  expect((await a.inject({ url: "/auth/me" })).json()).toMatchObject({ detail: "csrf-header" });
  expect((await a.inject({ url: "/auth/me", headers: { "x-setpiece-csrf": "1" } })).statusCode).toBe(200);
});

test("a route outside the fetch contract is not guarded", async () => {
  const res = await (await app()).inject({ method: "POST", url: "/auth/other" });
  expect(res.statusCode).toBe(200);
});
