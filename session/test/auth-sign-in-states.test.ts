import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { registerRoutes } from "../src/routes.ts";
import { buildApp } from "../src/server.ts";
import { memorySessionStore, type SessionData } from "../src/sessions.ts";

// Edges of OP-455 (several sign-ins per browser): error paths, order, expiry, bounds and the cookie's attributes.
const PUBLIC_URL = "https://keycloak.test:8443";
const ISSUER = `${PUBLIC_URL}/realms/setpiece`;
const ORIGIN = "http://localhost:4000";
const CLIENT_ID = "setpiece-alpha-web";
const CLIENT_SECRET = "client-secret-for-tests";
const SESSION_COOKIE = "__Host-Http-setpiece_session";
const SIGN_IN_COOKIE = "__Host-Http-setpiece_signin";
const HALF_AN_HOUR_MS = 30 * 60_000;

interface Grant {
  challenge: string;
  redirectUri: string;
  claims: Record<string, unknown>;
}
const grants = new Map<string, Grant>();
const tokenRequests: URLSearchParams[] = [];
let as: Server;
let asUrl: string;

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims: Record<string, unknown>) => `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.c2lnbmF0dXJl`;

beforeAll(async () => {
  as = createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString()));
    req.on("end", () => {
      const form = new URLSearchParams(body);
      tokenRequests.push(form);
      const send = (status: number, json: unknown) => {
        res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
      };
      const code = form.get("code") ?? "";
      const grant = grants.get(code);
      grants.delete(code);
      const verifier = form.get("code_verifier") ?? "";
      if (
        form.get("client_secret") !== CLIENT_SECRET ||
        grant === undefined ||
        createHash("sha256").update(verifier).digest("base64url") !== grant.challenge
      ) {
        return send(400, { error: "invalid_grant" });
      }
      send(200, {
        access_token: jwt({ sub: "person-1", typ: "Bearer" }),
        refresh_token: jwt({ typ: "Refresh" }),
        id_token: jwt(grant.claims),
        expires_in: 60,
        token_type: "Bearer",
      });
    });
  });
  await new Promise<void>((resolve) => as.listen(0, "127.0.0.1", resolve));
  const address = as.address();
  if (address === null || typeof address === "string") throw new Error("no address");
  asUrl = `http://127.0.0.1:${address.port}`;
});
afterAll(() => new Promise((resolve) => as.close(resolve)));

const apps: FastifyInstance[] = [];
afterEach(async () => {
  vi.useRealTimers();
  grants.clear();
  tokenRequests.length = 0;
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

async function helper(): Promise<FastifyInstance> {
  const dir = mkdtempSync(join(tmpdir(), "auth-states-"));
  const tenantsFile = join(dir, "tenants.yaml");
  writeFileSync(tenantsFile, "tenants:\n  - alias: dev\n    name: Development\n");
  const logger = createChassisLogger({ service: "web-session", write: () => undefined });
  const a = await buildApp(logger, createLifecycle());
  registerRoutes(a, {
    logger,
    sessions: memorySessionStore<SessionData>({ logger, idleMs: 1_800_000, absoluteMs: 36_000_000 }),
    settings: {
      port: 0,
      host: "127.0.0.1",
      logLevel: "info" as never,
      publicUrl: PUBLIC_URL,
      kongUrl: asUrl,
      origin: ORIGIN,
      clientId: CLIENT_ID,
      tenantsFile,
      sessionIdleSeconds: 1800,
      trustedProxies: "", supportContact: "", sessionMaxSeconds: 36000,
    },
    tokenFor: async () => "lapsed",
    secret: (name) => {
      if (name === "keycloak_alpha_web_secret") return CLIENT_SECRET;
      throw new Error(`no secret ${name}`);
    },
  });
  apps.push(a);
  return a;
}

function setCookies(res: { headers: Record<string, unknown> }): string[] {
  const h = res.headers["set-cookie"];
  return h === undefined ? [] : Array.isArray(h) ? (h as string[]) : [h as string];
}
function signInHeader(res: { headers: Record<string, unknown> }): string | undefined {
  return setCookies(res).find((s) => s.startsWith(`${SIGN_IN_COOKIE}=`));
}
/** The browser's sign-in cookie after this response: undefined when it was cleared or never set. */
function jarAfter(res: { headers: Record<string, unknown> }, before: string | undefined): string | undefined {
  const header = signInHeader(res);
  if (header === undefined) return before;
  if (/Max-Age=0(;|$)/.test(header)) return undefined;
  return header.slice(SIGN_IN_COOKIE.length + 1).split(";", 1)[0];
}

function claimsFor(nonce: string): Record<string, unknown> {
  return {
    iss: ISSUER,
    aud: CLIENT_ID,
    azp: CLIENT_ID,
    sub: "person-1",
    nonce,
    exp: Math.floor(Date.now() / 1000) + 300,
    iat: Math.floor(Date.now() / 1000),
  };
}

/** /auth/login from a browser holding `jar`, then Keycloak registers a code for it. */
async function login(app: FastifyInstance, returnTo: string, jar?: string) {
  const headers = jar === undefined ? {} : { cookie: `${SIGN_IN_COOKIE}=${jar}` };
  const res = await app.inject({ method: "GET", url: `/auth/login?return_to=${encodeURIComponent(returnTo)}`, headers });
  const location = new URL(String(res.headers.location));
  const state = location.searchParams.get("state") ?? "";
  const code = `code-${state}`;
  grants.set(code, {
    challenge: location.searchParams.get("code_challenge") ?? "",
    redirectUri: location.searchParams.get("redirect_uri") ?? "",
    claims: claimsFor(location.searchParams.get("nonce") ?? ""),
  });
  return { res, state, code, jar: jarAfter(res, jar) };
}

function callback(app: FastifyInstance, query: string, jar: string | undefined) {
  return app.inject({
    method: "GET",
    url: `/auth/callback?${query}`,
    headers: jar === undefined ? {} : { cookie: `${SIGN_IN_COOKIE}=${jar}` },
  });
}
const done = (state: string, code: string) => `state=${encodeURIComponent(state)}&code=${encodeURIComponent(code)}`;
const fakeState = (i: number) => `${String(i).padStart(2, "0")}${"A".repeat(41)}`;

test("a person cancelling in one tab doesn't break the sign-in in the other tab", async () => {
  const app = await helper();
  const a = await login(app, "/examples/a");
  const b = await login(app, "/examples/b", a.jar);
  const cancelled = await callback(app, `error=access_denied&state=${encodeURIComponent(a.state)}`, b.jar);
  expect(cancelled.statusCode).toBe(400);
  const jar = jarAfter(cancelled, b.jar);
  expect(jar?.split(".")).toEqual([b.state]);
  const res = await callback(app, done(b.state, b.code), jar);
  expect(res.statusCode).toBe(302);
  expect(res.headers.location).toBe("/examples/b");
});

test("another browser's real, pending state is refused with this browser's cookie (login CSRF), and this browser still signs in", async () => {
  const app = await helper();
  const attacker = await login(app, "/examples/evil");
  const victim = await login(app, "/examples/mine");
  const forged = await callback(app, done(attacker.state, attacker.code), victim.jar);
  expect(forged.statusCode).toBe(400);
  expect(setCookies(forged).some((c) => c.startsWith(`${SESSION_COOKIE}=`) && !/Max-Age=0/.test(c))).toBe(false);
  expect(tokenRequests).toHaveLength(0);
  const jar = jarAfter(forged, victim.jar);
  const res = await callback(app, done(victim.state, victim.code), jar);
  expect(res.statusCode).toBe(302);
  expect(res.headers.location).toBe("/examples/mine");
});

test("three tabs: finishing the middle one keeps the others newest first, and the last one clears the cookie", async () => {
  const app = await helper();
  const a = await login(app, "/examples/a");
  const b = await login(app, "/examples/b", a.jar);
  const c = await login(app, "/examples/c", b.jar);
  expect(c.jar?.split(".")).toEqual([c.state, b.state, a.state]);
  const rb = await callback(app, done(b.state, b.code), c.jar);
  expect(rb.headers.location).toBe("/examples/b");
  let jar = jarAfter(rb, c.jar);
  expect(jar?.split(".")).toEqual([c.state, a.state]);
  const ra = await callback(app, done(a.state, a.code), jar);
  expect(ra.headers.location).toBe("/examples/a");
  jar = jarAfter(ra, jar);
  expect(jar).toBe(c.state);
  const rc = await callback(app, done(c.state, c.code), jar);
  expect(rc.headers.location).toBe("/examples/c");
  expect(signInHeader(rc)).toMatch(/Max-Age=0/);
});

test("a state older than the sign-in TTL is refused even though it is in the cookie, and the newer tab still finishes", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const t0 = Date.UTC(2026, 11, 20, 9, 0, 0);
  vi.setSystemTime(t0);
  // Built after Date is faked, so the pending map's clock is the fake one.
  const app = await helper();
  const old = await login(app, "/examples/old");
  vi.setSystemTime(t0 + HALF_AN_HOUR_MS + 1_000);
  const fresh = await login(app, "/examples/fresh", old.jar);
  expect(fresh.jar?.split(".")).toContain(old.state);
  const lapsed = await callback(app, done(old.state, old.code), fresh.jar);
  expect(lapsed.statusCode).toBe(400);
  expect(tokenRequests).toHaveLength(0);
  const jar = jarAfter(lapsed, fresh.jar);
  expect(jar?.split(".")).toEqual([fresh.state]);
  const res = await callback(app, done(fresh.state, fresh.code), jar);
  expect(res.statusCode).toBe(302);
  expect(res.headers.location).toBe("/examples/fresh");
});

test("the sign-in cookie stays bounded even when the browser sends more states than the limit", async () => {
  const app = await helper();
  const many = Array.from({ length: 12 }, (_, i) => fakeState(i)).join(".");
  const l = await login(app, "/examples", many);
  const fromLogin = l.jar?.split(".") ?? [];
  expect(fromLogin[0]).toBe(l.state);
  expect(fromLogin.length).toBeLessThanOrEqual(5);
  expect((signInHeader(l.res) ?? "").length).toBeLessThan(400);

  const res = await callback(app, done(fakeState(0), "no-such-code"), many);
  expect(res.statusCode).toBe(400);
  const fromCallback = jarAfter(res, many);
  expect((fromCallback ?? "").split(".").filter((s) => s !== "").length).toBeLessThanOrEqual(5);
  expect((signInHeader(res) ?? "").length).toBeLessThan(400);
});

test("two callbacks racing with the same state: exactly one signs in", async () => {
  const app = await helper();
  const a = await login(app, "/examples/a");
  const b = await login(app, "/examples/b", a.jar);
  const results = await Promise.all([callback(app, done(b.state, b.code), b.jar), callback(app, done(b.state, b.code), b.jar)]);
  expect(results.map((r) => r.statusCode).sort()).toEqual([302, 400]);
  expect(tokenRequests).toHaveLength(1);
});

test("the sign-in cookie a callback rewrites is still __Host-, HttpOnly, Secure, Lax, Path=/ with no Domain and a bounded lifetime", async () => {
  const app = await helper();
  const a = await login(app, "/examples/a");
  const b = await login(app, "/examples/b", a.jar);
  const res = await callback(app, done(b.state, b.code), b.jar);
  expect(res.statusCode).toBe(302);
  const header = signInHeader(res) ?? "";
  expect(header.startsWith(`${SIGN_IN_COOKIE}=${a.state};`)).toBe(true);
  expect(header).toMatch(/; HttpOnly(;|$)/);
  expect(header).toMatch(/; Secure(;|$)/);
  expect(header).toMatch(/; SameSite=Lax(;|$)/);
  expect(header).toMatch(/; Path=\/(;|$)/);
  expect(header).not.toMatch(/Domain=/i);
  const maxAge = Number(/Max-Age=(\d+)/.exec(header)?.[1]);
  expect(maxAge).toBeGreaterThan(0);
  expect(maxAge).toBeLessThanOrEqual(1800);
});
