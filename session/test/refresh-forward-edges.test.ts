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

const EDGE = 'Bearer realm="setpiece"';
const ORIGIN = "http://localhost:4000";

interface Answer {
  status: number;
  body?: unknown;
  delayMs?: number;
}

/**
 * The helper's routes against a fake Kong: /v1/* echoes the token and body unless the token is in `refused`, in
 * which case it answers Kong's edge-auth refusal. Keycloak's token and logout endpoints answer as told.
 */
async function setup(opts: { token?: Answer; logout?: Answer } = {}) {
  const tokenAnswer = opts.token ?? { status: 200, body: { access_token: "access-1", refresh_token: "refresh-1", expires_in: 60 } };
  const logoutAnswer = opts.logout ?? { status: 204 };
  const kong = Fastify();
  kong.removeAllContentTypeParsers();
  kong.addContentTypeParser("*", { parseAs: "string" }, (_r, body, done) => done(null, body));
  const tokenCalls: string[] = [];
  const logoutCalls: string[] = [];
  const apiCalls: { token: string; method: string; body: unknown }[] = [];
  const refused = new Set<string>();
  kong.post("/realms/setpiece/protocol/openid-connect/token", async (request, reply) => {
    tokenCalls.push(request.body as string);
    if (tokenAnswer.delayMs) await new Promise((r) => setTimeout(r, tokenAnswer.delayMs));
    return reply.code(tokenAnswer.status).send(tokenAnswer.body);
  });
  kong.post("/realms/setpiece/protocol/openid-connect/logout", async (request, reply) => {
    logoutCalls.push(request.body as string);
    return reply.code(logoutAnswer.status).send(logoutAnswer.body);
  });
  kong.route({
    method: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    url: "/v1/*",
    handler: async (request, reply) => {
      const token = String(request.headers.authorization).replace("Bearer ", "");
      apiCalls.push({ token, method: request.method, body: request.body });
      if (refused.has(token)) {
        return reply.code(401).header("www-authenticate", EDGE).type("application/problem+json").send({ status: 401, code: "unauthenticated" });
      }
      return reply.code(request.method === "POST" ? 201 : 200).send({ token, body: request.body ?? null });
    },
  });
  await kong.listen({ port: 0, host: "127.0.0.1" });
  apps.push(kong);
  const { port } = kong.server.address() as { port: number };

  const dir = mkdtempSync(join(tmpdir(), "jit-op436-"));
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
      origin: ORIGIN,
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
  const profile = { personId: "p1", name: "Anne", email: null, organisation: null };
  const session = sessions.create({
    accessToken: "access-0",
    refreshToken: "refresh-0",
    // tokenSource reads the real clock; keep the token fresh for a long simulated session.
    expiresAt: Date.now() + 3_600_000,
    profile,
  });
  const headers = { cookie: `${SESSION_COOKIE}=${session.id}`, "x-setpiece-csrf": "1", origin: ORIGIN };
  const nearExpiry = () => sessions.update(session.id, { ...session.data, expiresAt: Date.now() + 5_000 });
  return { app, sessions, session, profile, tokenCalls, logoutCalls, apiCalls, refused, headers, nearExpiry, advance: (ms: number) => (now += ms) };
}

const clearsCookie = (h: unknown) => String(h).startsWith(`${SESSION_COOKIE}=; Max-Age=0`);

test("a POST refused at the edge is repeated once with the same body and the fresh token", async () => {
  const t = await setup();
  t.refused.add("access-0");
  const payload = JSON.stringify({ title: "Plan", n: 7 });
  const res = await t.app.inject({
    method: "POST",
    url: "/api/v1/examples",
    headers: { ...t.headers, "content-type": "application/json", "idempotency-key": "k-1" },
    payload,
  });
  expect(res.statusCode).toBe(201);
  expect(res.json()).toEqual({ token: "access-1", body: payload });
  expect(t.apiCalls.map((c) => c.token)).toEqual(["access-0", "access-1"]);
  expect(t.apiCalls.map((c) => c.body)).toEqual([payload, payload]);
  expect(t.tokenCalls).toHaveLength(1);
});

test("a second edge refusal reaches the browser as 401 without WWW-Authenticate, and the session is kept", async () => {
  const t = await setup();
  t.refused.add("access-0").add("access-1");
  const res = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
  expect(res.statusCode).toBe(401);
  expect(res.headers["www-authenticate"]).toBeUndefined();
  expect(t.apiCalls).toHaveLength(2);
  expect(t.tokenCalls).toHaveLength(1);
  expect(t.sessions.get(t.session.id)?.data.accessToken).toBe("access-1");
});

test("an edge refusal with Keycloak unavailable is 503 unavailable retryable, no repeat, session and cookie kept", async () => {
  const t = await setup({ token: { status: 503 } });
  t.refused.add("access-0");
  const res = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
  expect(res.statusCode).toBe(503);
  expect(res.json()).toMatchObject({ code: "unavailable", retryable: true });
  expect(res.headers["set-cookie"]).toBeUndefined();
  expect(t.apiCalls).toHaveLength(1);
  expect(t.sessions.get(t.session.id)?.data).toMatchObject({ accessToken: "access-0", refreshToken: "refresh-0" });
});

test("two concurrent requests refused at the edge share one forced refresh", async () => {
  const t = await setup({ token: { status: 200, body: { access_token: "access-1", refresh_token: "refresh-1", expires_in: 60 }, delayMs: 300 } });
  t.refused.add("access-0");
  const [a, b] = await Promise.all([
    t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers }),
    t.app.inject({ method: "GET", url: "/api/v1/examples?x=1", headers: t.headers }),
  ]);
  expect(a.statusCode).toBe(200);
  expect(b.statusCode).toBe(200);
  expect(a.json().token).toBe("access-1");
  expect(b.json().token).toBe("access-1");
  expect(t.tokenCalls).toHaveLength(1);
});

test("forwarded calls count as activity: a session in use outlives the idle limit, then lapses when left idle", async () => {
  const t = await setup();
  for (let i = 0; i < 3; i++) {
    t.advance(1_000_000);
    const res = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
    expect(res.statusCode).toBe(200);
  }
  t.advance(1_800_001);
  const res = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
  expect(res.statusCode).toBe(401);
  expect(res.json()).toMatchObject({ code: "unauthenticated" });
  expect(clearsCookie(res.headers["set-cookie"])).toBe(true);
  expect(t.tokenCalls).toHaveLength(0);
});

test("an active session lapses past the absolute limit: /api is 401 with no refresh attempted", async () => {
  const t = await setup();
  for (let elapsed = 0; elapsed + 1_000_000 <= 36_000_000; elapsed += 1_000_000) {
    t.advance(1_000_000);
    const ok = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
    expect(ok.statusCode).toBe(200);
  }
  t.advance(1_000_000);
  const res = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
  expect(res.statusCode).toBe(401);
  expect(clearsCookie(res.headers["set-cookie"])).toBe(true);
  expect(t.sessions.get(t.session.id)).toBeUndefined();
  expect(t.tokenCalls).toHaveLength(0);
});

test("a refresh keeps the profile: /auth/me still answers the person after the token is renewed", async () => {
  const t = await setup();
  t.nearExpiry();
  const res = await t.app.inject({ method: "GET", url: "/api/v1/examples", headers: t.headers });
  expect(res.json().token).toBe("access-1");
  const me = await t.app.inject({ method: "GET", url: "/auth/me", headers: t.headers });
  expect(me.statusCode).toBe(200);
  expect(me.json()).toEqual(t.profile);
  expect(t.sessions.get(t.session.id)?.data).toMatchObject({ refreshToken: "refresh-1", profile: t.profile });
});

test("POST /auth/logout without the CSRF header or from another origin is 403 and signs nobody out", async () => {
  const t = await setup();
  const noHeader = await t.app.inject({ method: "POST", url: "/auth/logout", headers: { cookie: t.headers.cookie, origin: ORIGIN } });
  expect(noHeader.statusCode).toBe(403);
  const otherOrigin = await t.app.inject({
    method: "POST",
    url: "/auth/logout",
    headers: { ...t.headers, origin: "https://evil.example" },
  });
  expect(otherOrigin.statusCode).toBe(403);
  expect(t.logoutCalls).toHaveLength(0);
  expect(t.sessions.get(t.session.id)).toBeDefined();
});
