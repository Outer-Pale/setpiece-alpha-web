import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import { SESSION_COOKIE, SIGN_IN_COOKIE } from "../src/auth/cookie.ts";
import type { Settings } from "../src/config.ts";
import { registerRoutes } from "../src/routes.ts";
import { buildApp } from "../src/server.ts";
import { memorySessionStore, type SessionData } from "../src/sessions.ts";

// A fake authorization server: Keycloak's token endpoint, nothing else (the browser's trip to Keycloak's login
// page is played by the test). Codes are single-use and bound to the PKCE challenge, as Keycloak's are.
const PUBLIC_URL = "https://keycloak.test:8443";
const ISSUER = `${PUBLIC_URL}/realms/setpiece`;
const ORIGIN = "http://localhost:4000";
const CLIENT_ID = "setpiece-alpha-web";
const CLIENT_SECRET = "client-secret-for-tests";
/** OP-431's check: every fetch to /auth/me carries the CSRF header. */
const CSRF = { "x-setpiece-csrf": "1" };
const PERSON = "8baad7d9-1111-4222-8333-944455556666";

interface Grant {
  challenge: string;
  redirectUri: string;
  claims: Record<string, unknown>;
}
const grants = new Map<string, Grant>();
const tokenRequests: URLSearchParams[] = [];
let tokenStatus: number | undefined;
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
      if (tokenStatus !== undefined) return send(tokenStatus, { error: "server_error" });
      if (req.url !== "/realms/setpiece/protocol/openid-connect/token") return send(404, {});
      if (form.get("client_id") !== CLIENT_ID || form.get("client_secret") !== CLIENT_SECRET) {
        return send(401, { error: "unauthorized_client" });
      }
      const code = form.get("code") ?? "";
      const grant = grants.get(code);
      grants.delete(code);
      const verifier = form.get("code_verifier") ?? "";
      if (
        form.get("grant_type") !== "authorization_code" ||
        grant === undefined ||
        grant.redirectUri !== form.get("redirect_uri") ||
        createHash("sha256").update(verifier).digest("base64url") !== grant.challenge
      ) {
        return send(400, { error: "invalid_grant" });
      }
      send(200, {
        access_token: jwt({ sub: PERSON, typ: "Bearer" }),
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
afterEach(() => {
  grants.clear();
  tokenRequests.length = 0;
  tokenStatus = undefined;
});

const lines: string[] = [];
let app: FastifyInstance;
let sessions: ReturnType<typeof memorySessionStore<SessionData>>;

async function helper(supportContact = ""): Promise<FastifyInstance> {
  const dir = mkdtempSync(join(tmpdir(), "auth-test-"));
  const tenantsFile = join(dir, "tenants.yaml");
  writeFileSync(tenantsFile, "tenants:\n  - alias: dev\n    id: 6f0f3c52-5c1e-4b7a-9d3e-2a8b1c4d7e90\n    name: Development\n");
  const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
  const a = await buildApp(logger, createLifecycle());
  sessions = memorySessionStore<SessionData>({ logger, idleMs: 1_800_000, absoluteMs: 36_000_000 });
  const settings: Settings = {
    port: 0,
    host: "127.0.0.1",
    // Config builds logLevel's literals with map(), so its static type is never.
    logLevel: "info" as never,
    publicUrl: PUBLIC_URL,
    kongUrl: asUrl,
    origin: ORIGIN,
    clientId: CLIENT_ID,
    tenantsFile,
    sessionIdleSeconds: 1800,
    trustedProxies: "", supportContact, sessionMaxSeconds: 36000,
  };
  registerRoutes(a, {
    logger,
    sessions,
    settings,
    tokenFor: async () => "lapsed",
    secret: (name) => {
      if (name === "keycloak_alpha_web_secret") return CLIENT_SECRET;
      throw new Error(`no secret ${name}`);
    },
  });
  return a;
}

beforeAll(async () => {
  app = await helper();
});
afterAll(() => app.close());

/** Set-Cookie headers as one array. */
function setCookies(res: { headers: Record<string, unknown> }): string[] {
  const h = res.headers["set-cookie"];
  return h === undefined ? [] : Array.isArray(h) ? (h as string[]) : [h as string];
}
function cookieValue(res: { headers: Record<string, unknown> }, name: string): string | undefined {
  const c = setCookies(res).find((s) => s.startsWith(`${name}=`));
  return c?.slice(name.length + 1).split(";", 1)[0];
}

/** GET /auth/login, then play Keycloak: register a code for that request with the given ID token claims. */
async function login(returnTo?: string, claims: (nonce: string) => Record<string, unknown> = goodClaims, signInCookie?: string) {
  const query = returnTo === undefined ? "" : `?return_to=${encodeURIComponent(returnTo)}`;
  const headers = signInCookie === undefined ? {} : { cookie: `${SIGN_IN_COOKIE}=${signInCookie}` };
  const res = await app.inject({ method: "GET", url: `/auth/login${query}`, headers });
  const location = new URL(String(res.headers.location));
  const state = location.searchParams.get("state") ?? "";
  const nonce = location.searchParams.get("nonce") ?? "";
  const code = `code-${state.slice(0, 8)}`;
  grants.set(code, {
    challenge: location.searchParams.get("code_challenge") ?? "",
    redirectUri: location.searchParams.get("redirect_uri") ?? "",
    claims: claims(nonce),
  });
  return { res, location, state, code, signIn: cookieValue(res, SIGN_IN_COOKIE) ?? "" };
}

function goodClaims(nonce: string): Record<string, unknown> {
  return {
    iss: ISSUER,
    aud: CLIENT_ID,
    azp: CLIENT_ID,
    sub: PERSON,
    nonce,
    exp: Math.floor(Date.now() / 1000) + 300,
    iat: Math.floor(Date.now() / 1000),
    name: "Alice Example",
    preferred_username: "test-dev",
    email: "test-dev@example.test",
    organization: { dev: { tenant_id: ["6f0f3c52-5c1e-4b7a-9d3e-2a8b1c4d7e90"] } },
  };
}

function callback(state: string, code: string, signIn: string | undefined) {
  return app.inject({
    method: "GET",
    url: `/auth/callback?state=${encodeURIComponent(state)}&code=${encodeURIComponent(code)}`,
    headers: signIn === undefined ? {} : { cookie: `${SIGN_IN_COOKIE}=${signIn}` },
  });
}

async function signIn(returnTo?: string) {
  const l = await login(returnTo);
  const res = await callback(l.state, l.code, l.signIn);
  return { res, session: cookieValue(res, SESSION_COOKIE) };
}

test("login redirects to Keycloak's authorize endpoint with code, PKCE S256, state and nonce", async () => {
  const { res, location, signIn: signInCookie } = await login("/examples");
  expect(res.statusCode).toBe(302);
  expect(`${location.origin}${location.pathname}`).toBe(`${ISSUER}/protocol/openid-connect/auth`);
  const q = location.searchParams;
  expect(q.get("response_type")).toBe("code");
  expect(q.get("client_id")).toBe(CLIENT_ID);
  expect(q.get("redirect_uri")).toBe(`${ORIGIN}/auth/callback`);
  expect(q.get("scope")?.split(" ")).toContain("openid");
  expect(q.get("code_challenge_method")).toBe("S256");
  expect(q.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(q.get("state")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(q.get("nonce")).toMatch(/^[A-Za-z0-9_-]{43}$/);
  expect(q.get("nonce")).not.toBe(q.get("state"));
  // The sign-in cookie binds the callback to this browser. Lax, because Keycloak's redirect back is cross-site.
  const cookie = setCookies(res).find((c) => c.startsWith(`${SIGN_IN_COOKIE}=`));
  expect(signInCookie).toBe(q.get("state"));
  expect(cookie).toMatch(/; HttpOnly/);
  expect(cookie).toMatch(/; Secure/);
  expect(cookie).toMatch(/; SameSite=Lax/);
  expect(cookie).toMatch(/; Path=\//);
  expect(cookie).not.toMatch(/Domain=/i);
  expect(res.headers["cache-control"]).toBe("no-store");
});

test("happy path: the callback stores the tokens, sets only an opaque session cookie and returns to the page", async () => {
  const before = lines.length;
  const l = await login("/examples/42?tab=share");
  const res = await callback(l.state, l.code, l.signIn);
  expect(res.statusCode).toBe(302);
  expect(res.headers.location).toBe("/examples/42?tab=share");

  // The token request: the code, the verifier and the client's own secret, to Kong's token endpoint.
  expect(tokenRequests).toHaveLength(1);
  expect(tokenRequests[0]?.get("redirect_uri")).toBe(`${ORIGIN}/auth/callback`);

  const session = cookieValue(res, SESSION_COOKIE) ?? "";
  const header = setCookies(res).find((c) => c.startsWith(`${SESSION_COOKIE}=`)) ?? "";
  expect(header).toMatch(/; HttpOnly/);
  expect(header).toMatch(/; Secure/);
  expect(header).toMatch(/; SameSite=Strict/);
  expect(header).toMatch(/; Path=\//);
  expect(header).not.toMatch(/Domain=|Max-Age=|Expires=/i);
  // Not a JWT: no dots, not base64 JSON. A 256-bit random id.
  expect(session).toMatch(/^[A-Za-z0-9_-]{43}$/);
  // Random bytes can start with "{" by chance, so ask whether they parse as JSON instead.
  expect(() => JSON.parse(Buffer.from(session, "base64url").toString("utf8"))).toThrow();
  // The sign-in cookie is cleared.
  expect(setCookies(res).find((c) => c.startsWith(`${SIGN_IN_COOKIE}=`))).toMatch(/Max-Age=0/);

  const stored = sessions.get(session)?.data;
  expect(stored?.accessToken.split(".")).toHaveLength(3);
  expect(stored?.refreshToken.split(".")).toHaveLength(3);
  expect(stored?.expiresAt).toBeGreaterThan(Date.now() + 50_000);
  expect(stored?.profile).toEqual({
    personId: PERSON,
    name: "Alice Example",
    email: "test-dev@example.test",
    organisation: "Development",
  });
  // No response body or log line holds a token.
  expect(res.body).not.toContain("eyJ");
  expect(lines.slice(before).join("")).not.toContain("eyJ");
});

test("/auth/me answers the person from the session, and 401 unauthenticated without one", async () => {
  const { session } = await signIn();
  const me = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: `${SESSION_COOKIE}=${session}`, ...CSRF } });
  expect(me.statusCode).toBe(200);
  expect(me.headers["cache-control"]).toBe("no-store");
  expect(me.json()).toEqual({
    personId: PERSON,
    name: "Alice Example",
    email: "test-dev@example.test",
    organisation: "Development",
  });
  expect(me.body).not.toContain("eyJ");

  for (const headers of [CSRF, { cookie: `${SESSION_COOKIE}=not-a-session`, ...CSRF }]) {
    const none = await app.inject({ method: "GET", url: "/auth/me", headers });
    expect(none.statusCode).toBe(401);
    expect(none.headers["content-type"]).toMatch(/^application\/problem\+json/);
    expect(none.json()).toMatchObject({ status: 401, code: "unauthenticated" });
  }
});

test("/auth/me falls back to the alias, and to null for a missing name, email or organisation", async () => {
  // An undefined claim is left out of the token's JSON.
  const l = await login(undefined, (nonce) => ({ ...goodClaims(nonce), name: undefined, email: undefined, organization: { other: {} } }));
  const res = await callback(l.state, l.code, l.signIn);
  const session = cookieValue(res, SESSION_COOKIE);
  const me = await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: `${SESSION_COOKIE}=${session}`, ...CSRF } });
  expect(me.json()).toEqual({ personId: PERSON, name: null, email: null, organisation: "other" });

  const l2 = await login(undefined, (nonce) => ({ ...goodClaims(nonce), organization: undefined }));
  const res2 = await callback(l2.state, l2.code, l2.signIn);
  const me2 = await app.inject({
    method: "GET",
    url: "/auth/me",
    headers: { cookie: `${SESSION_COOKIE}=${cookieValue(res2, SESSION_COOKIE)}`, ...CSRF },
  });
  expect(me2.json()).toMatchObject({ organisation: null });
});

/** A failed callback: the script-free sign-in-failed page, 400, and no session cookie. */
function expectFailed(res: Awaited<ReturnType<typeof callback>>) {
  expect(res.statusCode).toBe(400);
  expect(res.headers["content-type"]).toMatch(/^text\/html/);
  expect(res.body).toContain("Sign-in didn't work");
  expect(res.body).toContain("Start again from the sign-in page.");
  expect(res.body).toContain('href="/auth/login"');
  expect(res.body).not.toMatch(/<script/i);
  expect(cookieValue(res, SESSION_COOKIE)).toBeUndefined();
}

test("a callback with the wrong state answers 400 and sets no cookie", async () => {
  const l = await login();
  // State that doesn't match the browser's cookie (login CSRF), with no cookie, and one never issued.
  expectFailed(await callback("forged-state", l.code, l.signIn));
  expectFailed(await callback(l.state, l.code, undefined));
  expectFailed(await callback("forged-state", l.code, "forged-state"));
  expect(tokenRequests).toHaveLength(0);
});

test("a state works once: replaying a completed callback fails", async () => {
  const l = await login();
  expect((await callback(l.state, l.code, l.signIn)).statusCode).toBe(302);
  expectFailed(await callback(l.state, l.code, l.signIn));
});

test("two tabs: sign-ins started together both finish on their own page, in either order (OP-455)", async () => {
  for (const order of [[0, 1], [1, 0]] as const) {
    const a = await login("/examples/a");
    // The second tab's login carries the first tab's sign-in cookie, as the browser shares it.
    const b = await login("/examples/b", goodClaims, a.signIn);
    expect(b.signIn.split(".")).toEqual([b.state, a.state]);
    let jar: string | undefined = b.signIn;
    for (const tab of order.map((i) => [a, b][i]!)) {
      const res = await callback(tab.state, tab.code, jar);
      expect(res.statusCode).toBe(302);
      expect(res.headers.location).toBe(tab === a ? "/examples/a" : "/examples/b");
      const header = setCookies(res).find((c) => c.startsWith(`${SIGN_IN_COOKIE}=`)) ?? "";
      jar = /Max-Age=0/.test(header) ? undefined : cookieValue(res, SIGN_IN_COOKIE);
    }
    // Both states are spent, so the cookie is gone.
    expect(jar).toBeUndefined();
  }
});

test("the sign-in cookie keeps at most five recent states, drops the oldest and ignores anything that isn't a state", async () => {
  const tabs = [await login("/examples/0")];
  for (let i = 1; i < 6; i++) tabs.push(await login(`/examples/${i}`, goodClaims, tabs[i - 1]!.signIn));
  const jar = tabs[5]!.signIn;
  expect(jar.split(".")).toEqual(tabs.slice(1).map((t) => t.state).reverse());
  const header = setCookies(tabs[5]!.res).find((c) => c.startsWith(`${SIGN_IN_COOKIE}=`)) ?? "";
  expect(header).toMatch(/^__Host-Http-setpiece_signin=[^;]+; Max-Age=1800; HttpOnly; Secure; SameSite=Lax; Path=\/$/);
  // The oldest tab's state fell out of the cookie, so its callback is refused; a newer one still works.
  expectFailed(await callback(tabs[0]!.state, tabs[0]!.code, jar));
  expect((await callback(tabs[3]!.state, tabs[3]!.code, jar)).statusCode).toBe(302);

  const fresh = await login(undefined, goodClaims, "forged-state.%3Cscript%3E..x");
  expect(fresh.signIn).toBe(fresh.state);
});

test("a callback keeps the other tabs' states and drops only the one it was given", async () => {
  const a = await login();
  const b = await login(undefined, goodClaims, a.signIn);
  // A forged state leaves both pending sign-ins in the cookie.
  const forged = await callback("forged-state", a.code, b.signIn);
  expectFailed(forged);
  expect(cookieValue(forged, SIGN_IN_COOKIE)).toBe(b.signIn);
  const done = await callback(b.state, b.code, b.signIn);
  expect(done.statusCode).toBe(302);
  expect(cookieValue(done, SIGN_IN_COOKIE)).toBe(a.state);
  // b's state was taken once and its cookie entry is gone, so presenting it again fails.
  expectFailed(await callback(b.state, b.code, b.signIn));
});

test("a reused code is refused by the authorization server and answers 400", async () => {
  const first = await login();
  expect((await callback(first.state, first.code, first.signIn)).statusCode).toBe(302);
  // A fresh sign-in that presents the code already spent.
  const second = await login();
  expectFailed(await callback(second.state, first.code, second.signIn));
});

test("an ID token with the wrong nonce, issuer, audience or expiry answers 400", async () => {
  const bad: ((nonce: string) => Record<string, unknown>)[] = [
    (nonce) => ({ ...goodClaims(nonce), nonce: "another-nonce" }),
    (nonce) => ({ ...goodClaims(nonce), nonce: undefined }),
    (nonce) => ({ ...goodClaims(nonce), iss: "https://kong:8443/realms/setpiece" }),
    (nonce) => ({ ...goodClaims(nonce), aud: "setpiece-edge" }),
    (nonce) => ({ ...goodClaims(nonce), aud: ["setpiece-edge", CLIENT_ID], azp: "setpiece-edge" }),
    (nonce) => ({ ...goodClaims(nonce), exp: Math.floor(Date.now() / 1000) - 10 }),
    (nonce) => ({ ...goodClaims(nonce), sub: undefined }),
  ];
  for (const claims of bad) {
    const l = await login(undefined, claims);
    expectFailed(await callback(l.state, l.code, l.signIn));
  }
});

test("Keycloak's error answer (the person cancelled) answers 400", async () => {
  const l = await login();
  const res = await app.inject({
    method: "GET",
    url: `/auth/callback?error=access_denied&state=${l.state}`,
    headers: { cookie: `${SIGN_IN_COOKIE}=${l.signIn}` },
  });
  expectFailed(res);
});

test("the sign-in failure page shows the operator's contact as text (plan 1.10)", async () => {
  const a = await helper("Sam <Lee>");
  const res = await a.inject("/auth/callback?state=nope&code=x");
  await a.close();
  expect(res.statusCode).toBe(400);
  expect(res.body).toContain("<p>Need help? Contact Sam &lt;Lee&gt;.</p>");
});

test("a token endpoint that fails or can't be reached answers the 503 unavailable page", async () => {
  tokenStatus = 503;
  const l = await login();
  const res = await callback(l.state, l.code, l.signIn);
  expect(res.statusCode).toBe(503);
  expect(res.headers["content-type"]).toMatch(/^text\/html/);
  expect(res.body).toContain("Temporarily unavailable");
  expect(res.body).toContain("Part of Setpiece isn't answering right now. Try again in a few seconds.");
  expect(res.body).toContain('href="/auth/login"');
  expect(cookieValue(res, SESSION_COOKIE)).toBeUndefined();
});

test.each([
  ["https://evil.example", "/"],
  ["//evil.example", "/"],
  ["//evil.example/examples", "/"],
  ["/\\evil.example", "/"],
  ["\\\\evil.example", "/"],
  ["/\t/evil.example", "/"],
  ["javascript:alert(1)", "/"],
  ["examples", "/"],
  ["/auth/login", "/"],
  ["/api/v1/examples", "/"],
  ["/examples/../auth/me", "/"],
  ["", "/"],
  ["/examples", "/examples"],
  ["/examples/7?x=1#top", "/examples/7?x=1#top"],
])("return_to %j returns to %j", async (returnTo, expected) => {
  const { res } = await signIn(returnTo);
  expect(res.statusCode).toBe(302);
  expect(res.headers.location).toBe(expected);
});

test("no return_to returns to /, and a repeated return_to is refused", async () => {
  expect((await signIn()).res.headers.location).toBe("/");
  const l = await app.inject({ method: "GET", url: "/auth/login?return_to=/a&return_to=/b" });
  const state = new URL(String(l.headers.location)).searchParams.get("state") ?? "";
  const location = new URL(String(l.headers.location));
  grants.set("code-repeat", {
    challenge: location.searchParams.get("code_challenge") ?? "",
    redirectUri: location.searchParams.get("redirect_uri") ?? "",
    claims: goodClaims(location.searchParams.get("nonce") ?? ""),
  });
  const res = await callback(state, "code-repeat", cookieValue(l, SIGN_IN_COOKIE));
  expect(res.headers.location).toBe("/");
});

test("signing in again replaces the browser's old session", async () => {
  const { session: old } = await signIn();
  const l = await login();
  const res = await app.inject({
    method: "GET",
    url: `/auth/callback?state=${l.state}&code=${l.code}`,
    headers: { cookie: `${SIGN_IN_COOKIE}=${l.signIn}; ${SESSION_COOKIE}=${old}` },
  });
  expect(res.statusCode).toBe(302);
  expect(cookieValue(res, SESSION_COOKIE)).not.toBe(old);
  expect(sessions.get(old ?? "")).toBeUndefined();
});

test("the callback's log line has no code or state, and no log line holds a token", async () => {
  const before = lines.length;
  await signIn("/examples");
  const l = await login();
  await callback("forged-state", l.code, l.signIn);
  const logged = lines.slice(before).join("");
  expect(logged).toContain('"path":"/auth/callback"');
  expect(logged).not.toContain("code=");
  expect(logged).not.toContain(l.code);
  expect(logged).not.toContain(l.state);
  expect(logged).not.toContain("eyJ");
});

// Change password (plan 3.10): Keycloak's own page, asked for with kc_action, and how it ended given back to the page.
async function changePassword(kcAction: string, status: string | undefined, session?: string) {
  const res = await app.inject({
    method: "GET",
    url: `/auth/login?return_to=/me%3Ftab%3Da&kc_action=${kcAction}`,
    headers: session === undefined ? {} : { cookie: `${SESSION_COOKIE}=${session}` },
  });
  const location = new URL(String(res.headers.location));
  const state = location.searchParams.get("state") ?? "";
  grants.set("code-action", {
    challenge: location.searchParams.get("code_challenge") ?? "",
    redirectUri: `${ORIGIN}/auth/callback`,
    claims: goodClaims(location.searchParams.get("nonce") ?? ""),
  });
  const back = await app.inject({
    method: "GET",
    url: `/auth/callback?state=${state}&code=code-action${status === undefined ? "" : `&kc_action_status=${encodeURIComponent(status)}`}`,
    headers: { cookie: `${SIGN_IN_COOKIE}=${cookieValue(res, SIGN_IN_COOKIE)}` },
  });
  return { asked: location.searchParams.get("kc_action"), back };
}

test.each([
  ["success", "/me?tab=a&kc_action_status=success"],
  ["cancelled", "/me?tab=a&kc_action_status=cancelled"],
  ["error", "/me?tab=a&kc_action_status=error"],
  ["<script>&x=1", "/me?tab=a&kc_action_status=error"],
  [undefined, "/me?tab=a"],
])("change password: Keycloak's status %s goes back to the page", async (status, expected) => {
  const { asked, back } = await changePassword("UPDATE_PASSWORD", status);
  expect(asked).toBe("UPDATE_PASSWORD");
  expect(back.statusCode).toBe(302);
  expect(back.headers.location).toBe(expected);
  expect(cookieValue(back, SESSION_COOKIE)).toMatch(/^[A-Za-z0-9_-]{43}$/);
});

test("change password ends the session it started from, whose Strict cookie doesn't come back with Keycloak's redirect", async () => {
  const me = async (session = "") =>
    (await app.inject({ method: "GET", url: "/auth/me", headers: { ...CSRF, cookie: `${SESSION_COOKIE}=${session}` } })).statusCode;
  const { session: old } = await signIn("/me");
  expect(await me(old)).toBe(200);
  const { back } = await changePassword("UPDATE_PASSWORD", "success", old);
  expect(await me(old)).toBe(401);
  expect(await me(cookieValue(back, SESSION_COOKIE))).toBe(200);
});

test("two-step sign-in: only two_step=1 asks Keycloak for the second step, and for a new sign-in", async () => {
  const asked = async (query: string) => {
    const { headers } = await app.inject({ method: "GET", url: `/auth/login?return_to=/organisation/people%23two-step${query}` });
    const { searchParams } = new URL(String(headers.location));
    return [searchParams.get("acr_values"), searchParams.get("prompt")];
  };
  expect(await asked("&two_step=1")).toEqual(["2", "login"]);
  for (const other of ["", "&two_step=0", "&two_step=1&two_step=1", "&acr_values=2&prompt=none"]) expect(await asked(other), other).toEqual([null, null]);
});

test("any other kc_action is a plain sign-in, and its status is not passed on", async () => {
  for (const name of ["delete_account", "update_password", "UPDATE_PASSWORD&kc_action=delete_account"]) {
    const { asked, back } = await changePassword(name, "success");
    expect(asked, name).toBeNull();
    expect(back.headers.location, name).toBe("/me?tab=a");
  }
});
