import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, test } from "vitest";
import { registerRoutes, type RouteContext } from "../src/routes.ts";
import { buildApp } from "../src/server.ts";
import { memorySessionStore, type SessionData } from "../src/sessions.ts";
import { fakeKong } from "./fixtures/fake-kong.ts";
import { startFiles } from "./process.ts";

const ORIGIN = "https://alpha.example";
let kong: Awaited<ReturnType<typeof fakeKong>>;
let app: FastifyInstance;
let base: string;

beforeEach(async () => {
  kong = await fakeKong();
  const logger = createChassisLogger({ service: "web-session", write: () => {} });
  app = await buildApp(logger, createLifecycle());
  const settings: RouteContext["settings"] = { port: 0, host: "127.0.0.1", origin: ORIGIN, kongUrl: kong.url, logLevel: "info" as RouteContext["settings"]["logLevel"],
    publicUrl: "https://keycloak.example", clientId: "setpiece-alpha-web", tenantsFile: startFiles().TENANTS_FILE ?? "" };
  const context: RouteContext = {
    logger,
    sessions: memorySessionStore<SessionData>({ logger }),
    secret: () => "",
    settings,
    tokenFor: async (request) => ((request.headers.cookie ?? "").includes("sid=good") ? "tok-A" : "lapsed"),
  };
  registerRoutes(app, context);
  // A later module's fetch route, as OP-430 adds: the guard registered by registerRoutes must cover it.
  app.post("/auth/logout", async () => ({ ok: true }));
  base = await app.listen({ port: 0, host: "127.0.0.1" });
});
afterEach(async () => {
  await app.close();
  await kong.close();
});

test("registerRoutes wires the forward to settings.kongUrl and the CSRF check to settings.origin", async () => {
  const ok = await fetch(`${base}/api/v1/examples`, {
    method: "POST",
    headers: { "x-setpiece-csrf": "1", origin: ORIGIN, cookie: "sid=good", "content-type": "application/json" },
    body: "{}",
  });
  expect(ok.status).toBe(200);
  expect(kong.seen).toHaveLength(1);
  expect(kong.seen[0]!.headers["authorization"]).toBe("Bearer tok-A");

  const defaultOrigin = await fetch(`${base}/api/v1/examples`, {
    method: "POST",
    headers: { "x-setpiece-csrf": "1", origin: "http://localhost:4000", cookie: "sid=good" },
    body: "{}",
  });
  expect(defaultOrigin.status).toBe(403);
  expect(await defaultOrigin.json()).toMatchObject({ code: "forbidden", detail: "origin" });

  const noSession = await fetch(`${base}/api/v1/examples`, { headers: { "x-setpiece-csrf": "1" } });
  expect(noSession.status).toBe(401);

  const logout = await fetch(`${base}/auth/logout`, { method: "POST", headers: { origin: ORIGIN } });
  expect(logout.status).toBe(403);
  expect(kong.seen).toHaveLength(1);
});
