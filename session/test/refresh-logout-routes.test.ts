import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, expect, test } from "vitest";
import { SESSION_COOKIE } from "../src/auth/cookie.ts";
import { tokenForRequest } from "../src/auth/refresh.ts";
import { registerRoutes, type RouteContext } from "../src/routes.ts";
import { buildApp } from "../src/server.ts";
import { memorySessionStore, type SessionData } from "../src/sessions.ts";

const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

/** The helper's routes against a fake Kong that only has Keycloak's logout endpoint. */
async function setup(keycloak: { status: number; body?: unknown }, token: { status: number; body?: unknown } = { status: 503 }) {
  const kong = Fastify();
  const calls: string[] = [];
  kong.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_r, body, done) => done(null, body));
  kong.post("/realms/setpiece/protocol/openid-connect/logout", async (request, reply) => {
    calls.push(request.body as string);
    return reply.code(keycloak.status).send(keycloak.body);
  });
  const refused = new Set<string>();
  const apiCalls: string[] = [];
  kong.get("/v1/examples", async (request, reply) => {
    const token = String(request.headers.authorization).replace("Bearer ", "");
    apiCalls.push(token);
    if (refused.has(token)) return reply.code(401).header("www-authenticate", 'Bearer realm="setpiece"').type("application/problem+json").send({ status: 401, code: "unauthenticated" });
    return { token };
  });
  kong.post("/v1/examples", async (request, reply) => {
    apiCalls.push(String(request.headers.authorization).replace("Bearer ", ""));
    return reply.code(401).type("application/problem+json").send({ status: 401, code: "unauthenticated" });
  });
  kong.post("/realms/setpiece/protocol/openid-connect/token", async (request, reply) => {
    calls.push(request.body as string);
    return reply.code(token.status).send(token.body);
  });
  await kong.listen({ port: 0, host: "127.0.0.1" });
  apps.push(kong);
  const { port } = kong.server.address() as { port: number };

  const dir = mkdtempSync(join(tmpdir(), "logout-route-"));
  const tenantsFile = join(dir, "tenants.yaml");
  writeFileSync(tenantsFile, "tenants: []\n");
  let now = Date.now();
  const logger = createChassisLogger({ service: "web-session", write: () => {} });
  const sessions = memorySessionStore<SessionData>({ logger, clock: () => now, idleMs: 1_800_000, absoluteMs: 36_000_000 });
  const app = await buildApp(logger, createLifecycle());
  const shared: Omit<RouteContext, "tokenFor"> = {
    logger,
    sessions,
    settings: {
      port: 0,
      host: "127.0.0.1",
      logLevel: "info" as never,
      publicUrl: "https://localhost:8443",
      kongUrl: `http://127.0.0.1:${port}`,
      origin: "http://localhost:4000",
      clientId: "setpiece-alpha-web",
      tenantsFile,
      sessionIdleSeconds: 1800,
      trustedProxies: "", supportContact: "", sessionMaxSeconds: 36000,
    },
    secret: (name) => {
      if (name === "keycloak_alpha_web_secret") return "s3cret";
      throw new Error(`no secret ${name}`);
    },
  };
  registerRoutes(app, { ...shared, tokenFor: tokenForRequest(shared) });
  apps.push(app);
  const session = sessions.create({
    accessToken: "access-0",
    refreshToken: "refresh-0",
    expiresAt: now + 60_000,
    profile: { personId: "p1", name: "Anne", email: null, organisation: null },
  });
  const headers = { cookie: `${SESSION_COOKIE}=${session.id}`, "x-setpiece-csrf": "1", origin: "http://localhost:4000" };
  /** Leaves 5 s on the access token, inside the refresh margin (tokenFor reads the real clock). */
  const nearExpiry = () => sessions.update(session.id, { ...session.data, expiresAt: Date.now() + 5_000 });
  return { app, sessions, session, calls, apiCalls, refused, headers, nearExpiry, advance: (ms: number) => (now += ms) };
}

const clearsCookie = (h: unknown) => String(h).startsWith(`${SESSION_COOKIE}=; Max-Age=0`);

test("POST /auth/logout: 204, cookie cleared, session gone, Keycloak told with the refresh token; /auth/me is then 401", async () => {
  const t = await setup({ status: 204 });
  const res = await t.app.inject({ method: "POST", url: "/auth/logout", headers: t.headers });
  expect(res.statusCode).toBe(204);
  expect(clearsCookie(res.headers["set-cookie"])).toBe(true);
  expect(res.headers["cache-control"]).toBe("no-store");
  expect(t.sessions.get(t.session.id)).toBeUndefined();
  expect(Object.fromEntries(new URLSearchParams(t.calls[0]))).toEqual({
    client_id: "setpiece-alpha-web",
    client_secret: "s3cret",
    refresh_token: "refresh-0",
  });
  const me = await t.app.inject({ method: "GET", url: "/auth/me", headers: t.headers });
  expect(me.statusCode).toBe(401);
  expect(me.json()).toMatchObject({ code: "unauthenticated" });
});

test("Keycloak refusing: 502 logout-failed, but the helper's session and cookie are gone", async () => {
  const t = await setup({ status: 500 });
  const res = await t.app.inject({ method: "POST", url: "/auth/logout", headers: t.headers });
  expect(res.statusCode).toBe(502);
  expect(res.headers["content-type"]).toMatch(/^application\/problem\+json/);
  expect(res.json()).toMatchObject({ status: 502, code: "logout-failed" });
  expect(clearsCookie(res.headers["set-cookie"])).toBe(true);
  expect(t.sessions.get(t.session.id)).toBeUndefined();
});

test("logout with no session is 204 and calls nobody", async () => {
  const t = await setup({ status: 204 });
  const res = await t.app.inject({
    method: "POST",
    url: "/auth/logout",
    headers: { "x-setpiece-csrf": "1", origin: "http://localhost:4000" },
  });
  expect(res.statusCode).toBe(204);
  expect(t.calls).toHaveLength(0);
});

test("logout with a cookie the helper no longer knows (after a restart): 502 logout-failed, cookie cleared, nobody called", async () => {
  const t = await setup({ status: 204 });
  const res = await t.app.inject({
    method: "POST",
    url: "/auth/logout",
    headers: { ...t.headers, cookie: `${SESSION_COOKIE}=a-session-from-before-the-restart` },
  });
  expect(res.statusCode).toBe(502);
  expect(res.json()).toMatchObject({ status: 502, code: "logout-failed" });
  expect(clearsCookie(res.headers["set-cookie"])).toBe(true);
  expect(t.calls).toHaveLength(0);
});

test("logout on an idle-lapsed session is 204 with the cookie cleared: Keycloak's session lapsed in step, nobody called", async () => {
  const t = await setup({ status: 204 });
  t.advance(1_800_001);
  const res = await t.app.inject({ method: "POST", url: "/auth/logout", headers: t.headers });
  expect(res.statusCode).toBe(204);
  expect(clearsCookie(res.headers["set-cookie"])).toBe(true);
  expect(t.calls).toHaveLength(0);
});

test("/auth/me on an idle-lapsed session is 401 unauthenticated with the cookie cleared", async () => {
  const t = await setup({ status: 204 });
  t.advance(1_800_001);
  const me = await t.app.inject({ method: "GET", url: "/auth/me", headers: t.headers });
  expect(me.statusCode).toBe(401);
  expect(me.json()).toMatchObject({ code: "unauthenticated" });
  expect(clearsCookie(me.headers["set-cookie"])).toBe(true);
});

test("/api forward: a fresh token as stored; an expired one refreshed through Kong's token endpoint", async () => {
  const t = await setup({ status: 204 }, { status: 200, body: { access_token: "access-1", refresh_token: "refresh-1", expires_in: 60 } });
  const first = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
  expect(first.json()).toEqual({ token: "access-0" });
  t.nearExpiry();
  const second = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
  expect(second.json()).toEqual({ token: "access-1" });
  expect(new URLSearchParams(t.calls[0]).get("grant_type")).toBe("refresh_token");
  expect(second.headers["set-cookie"]).toBeUndefined();
});

test("/api forward: invalid_grant is lapsed with the cookie cleared; no cookie at all is lapsed too", async () => {
  const t = await setup({ status: 204 }, { status: 400, body: { error: "invalid_grant" } });
  t.nearExpiry();
  const res = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
  expect(res.statusCode).toBe(401);
  expect(res.json()).toMatchObject({ code: "unauthenticated" });
  expect(clearsCookie(res.headers["set-cookie"])).toBe(true);
  expect(t.sessions.get(t.session.id)).toBeUndefined();
  const none = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: { "x-setpiece-csrf": "1" } });
  expect(none.statusCode).toBe(401);
});

test("/api forward: Keycloak down is unavailable, and the session and cookie stay", async () => {
  const t = await setup({ status: 204 }, { status: 503 });
  t.nearExpiry();
  const res = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
  expect(res.statusCode).toBe(503);
  expect(res.json()).toMatchObject({ code: "unavailable", retryable: true });
  expect(res.headers["set-cookie"]).toBeUndefined();
  expect(t.sessions.get(t.session.id)).toBeDefined();
});

test("/api forward: Kong refusing a token the helper thought valid gets one refresh and one repeat, then 200", async () => {
  const t = await setup({ status: 204 }, { status: 200, body: { access_token: "access-1", refresh_token: "refresh-1", expires_in: 60 } });
  t.refused.add("access-0");
  const res = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ token: "access-1" });
  expect(t.apiCalls).toEqual(["access-0", "access-1"]);
  expect(t.calls).toHaveLength(1);
  expect(res.headers["www-authenticate"]).toBeUndefined();
});

test("/api forward: Kong refusing the refreshed token too: its 401 reaches the browser, with no second repeat", async () => {
  const t = await setup({ status: 204 }, { status: 200, body: { access_token: "access-1", refresh_token: "refresh-1", expires_in: 60 } });
  t.refused.add("access-0").add("access-1");
  const res = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
  expect(res.statusCode).toBe(401);
  expect(res.json()).toMatchObject({ code: "unauthenticated" });
  expect(t.apiCalls).toEqual(["access-0", "access-1"]);
});

test("/api forward: Kong refusing and the refresh refused: 401 with the cookie cleared and the session gone", async () => {
  const t = await setup({ status: 204 }, { status: 400, body: { error: "invalid_grant" } });
  t.refused.add("access-0");
  const res = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
  expect(res.statusCode).toBe(401);
  expect(clearsCookie(res.headers["set-cookie"])).toBe(true);
  expect(t.sessions.get(t.session.id)).toBeUndefined();
  expect(t.apiCalls).toEqual(["access-0"]);
});

test("/api forward: a 401 that isn't Kong's edge refusal (no WWW-Authenticate) is passed on, never repeated", async () => {
  const t = await setup({ status: 204 }, { status: 200, body: { access_token: "access-1", refresh_token: "refresh-1", expires_in: 60 } });
  const res = await t.app.inject({
    method: "POST",
    url: "/api/v1/examples",
    headers: { ...t.headers, "content-type": "application/json" },
    payload: "{}",
  });
  expect(res.statusCode).toBe(401);
  expect(t.apiCalls).toEqual(["access-0"]);
  expect(t.calls).toHaveLength(0);
});
