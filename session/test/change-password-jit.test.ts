import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";
import { SESSION_COOKIE, SIGN_IN_COOKIE } from "../src/auth/cookie.ts";
import { registerRoutes } from "../src/routes.ts";
import { buildApp } from "../src/server.ts";
import { memorySessionStore, type SessionData } from "../src/sessions.ts";
import { fakeKong } from "./fixtures/fake-kong.ts";

// Independent tests for plan 3.10 (jit): Change password's way back through the helper, in the states
// auth.test.ts does not reach. The fake Kong plays Keycloak's token endpoint.
const PUBLIC_URL = "https://keycloak.test:8443";
const ORIGIN = "http://localhost:4000";
const CLIENT_ID = "setpiece-alpha-web";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims: Record<string, unknown>) => `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.c2lnbmF0dXJl`;

/** Each code's sign-in, as Keycloak would remember it. */
const grants = new Map<string, { challenge: string; nonce: string }>();
let tokenDown = false;
let kong: Awaited<ReturnType<typeof fakeKong>>;
let app: FastifyInstance;

beforeAll(async () => {
  kong = await fakeKong();
  kong.answer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    };
    if (tokenDown) return send(503, { error: "server_error" });
    const form = new URLSearchParams(req.body.toString());
    const grant = grants.get(form.get("code") ?? "");
    const challenge = createHash("sha256").update(form.get("code_verifier") ?? "").digest("base64url");
    if (grant === undefined || grant.challenge !== challenge) return send(400, { error: "invalid_grant" });
    send(200, {
      access_token: jwt({ sub: "person-1" }),
      refresh_token: jwt({ typ: "Refresh" }),
      id_token: jwt({
        iss: `${PUBLIC_URL}/realms/setpiece`,
        aud: CLIENT_ID,
        azp: CLIENT_ID,
        sub: "person-1",
        nonce: grant.nonce,
        exp: Math.floor(Date.now() / 1000) + 300,
      }),
      expires_in: 60,
    });
  });
  const tenantsFile = join(mkdtempSync(join(tmpdir(), "change-password-jit-")), "tenants.yaml");
  writeFileSync(tenantsFile, "tenants: []\n");
  const logger = createChassisLogger({ service: "web-session", write: () => {} });
  app = await buildApp(logger, createLifecycle());
  registerRoutes(app, {
    logger,
    sessions: memorySessionStore<SessionData>({ logger, idleMs: 1_800_000, absoluteMs: 36_000_000 }),
    settings: {
      port: 0,
      host: "127.0.0.1",
      logLevel: "info" as never,
      publicUrl: PUBLIC_URL,
      kongUrl: kong.url,
      origin: ORIGIN,
      clientId: CLIENT_ID,
      tenantsFile,
      sessionIdleSeconds: 1800,
      trustedProxies: "",
      supportContact: "",
      sessionMaxSeconds: 36000,
    },
    tokenFor: async () => "lapsed",
    secret: () => "client-secret-for-tests",
  });
});
afterAll(async () => {
  await app.close();
  await kong.close();
});
beforeEach(() => {
  grants.clear();
  tokenDown = false;
});

function cookieValue(res: { headers: Record<string, unknown> }, name: string): string | undefined {
  const cookies = [res.headers["set-cookie"] ?? []].flat() as string[];
  return cookies.find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1).split(";", 1)[0];
}

/** GET /auth/login, with a code ready for its callback. `jar` is the browser's sign-in cookie so far. */
async function start(query: Record<string, string>, jar = "") {
  const res = await app.inject({
    method: "GET",
    url: `/auth/login?${new URLSearchParams(query)}`,
    headers: { cookie: `${SIGN_IN_COOKIE}=${jar}` },
  });
  const asked = new URL(String(res.headers.location)).searchParams;
  const state = asked.get("state") ?? "";
  const code = `code-${state}`;
  grants.set(code, { challenge: asked.get("code_challenge") ?? "", nonce: asked.get("nonce") ?? "" });
  return { state, code, jar: cookieValue(res, SIGN_IN_COOKIE) ?? "" };
}

/** Keycloak sends the browser back; `status` is what it adds to the address. */
const comeBack = (signIn: { state: string; code: string }, jar: string, status: string, session = "") =>
  app.inject({
    method: "GET",
    url: `/auth/callback?${new URLSearchParams({ state: signIn.state, code: signIn.code })}${status}`,
    headers: { cookie: `${SIGN_IN_COOKIE}=${jar}; ${SESSION_COOKIE}=${session}` },
  });

test("jit two-tabs: Change password in one tab and a plain sign-in in another each end on their own page, and only Change password is told how it ended", async () => {
  const change = await start({ return_to: "/me", kc_action: "UPDATE_PASSWORD" });
  const plain = await start({ return_to: "/examples" }, change.jar);

  const plainBack = await comeBack(plain, plain.jar, "&kc_action_status=success");
  expect(plainBack.statusCode).toBe(302);
  expect(plainBack.headers.location).toBe("/examples");

  const changeBack = await comeBack(change, cookieValue(plainBack, SIGN_IN_COOKIE) ?? "", "&kc_action_status=cancelled");
  expect(changeBack.statusCode).toBe(302);
  expect(changeBack.headers.location).toBe("/me?kc_action_status=cancelled");
});

test("jit stale-status: a page address that already says success is told only how this change ended, and keeps its query and hash", async () => {
  const change = await start({ return_to: "/me?kc_action_status=success&tab=a%26b#password", kc_action: "UPDATE_PASSWORD" });
  const back = await comeBack(change, change.jar, "&kc_action_status=error");
  expect(back.statusCode).toBe(302);
  const url = new URL(String(back.headers.location), ORIGIN);
  expect(url.origin).toBe(ORIGIN);
  expect(url.pathname).toBe("/me");
  expect(url.searchParams.getAll("kc_action_status")).toEqual(["error"]);
  expect(url.searchParams.get("tab")).toBe("a&b");
  expect(url.hash).toBe("#password");
});

test("jit failed-way-back: when the sign-in fails on the way back the person gets the helper's page, and stays signed in as before", async () => {
  const first = await start({ return_to: "/me" });
  const session = cookieValue(await comeBack(first, first.jar, ""), SESSION_COOKIE) ?? "";
  expect(session).not.toBe("");

  const change = await start({ return_to: "/me", kc_action: "UPDATE_PASSWORD" });
  tokenDown = true;
  const back = await comeBack(change, change.jar, "&kc_action_status=success", session);
  expect(back.statusCode).toBe(503);
  expect(back.headers["content-type"]).toMatch(/^text\/html/);
  expect(back.headers.location).toBeUndefined();
  expect(back.body).toContain("Temporarily unavailable");
  expect(cookieValue(back, SESSION_COOKIE)).toBeUndefined();

  const me = await app.inject({
    method: "GET",
    url: "/auth/me",
    headers: { cookie: `${SESSION_COOKIE}=${session}`, "x-setpiece-csrf": "1" },
  });
  expect(me.statusCode).toBe(200);
});
