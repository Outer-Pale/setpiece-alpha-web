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

// Independent tests for plan 3.6 (jit): two-step sign-in all the way through the helper and back. The fake Kong plays
// Keycloak's token endpoint.
const PUBLIC_URL = "https://keycloak.test:8443";
const ORIGIN = "http://localhost:4000";
const CLIENT_ID = "setpiece-alpha-web";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims: Record<string, unknown>) => `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.c2lnbmF0dXJl`;

/** Each code's sign-in, as Keycloak would remember it. */
const grants = new Map<string, { challenge: string; nonce: string }>();
let kong: Awaited<ReturnType<typeof fakeKong>>;
let app: FastifyInstance;

beforeAll(async () => {
  kong = await fakeKong();
  kong.answer((req, res) => {
    const send = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(body));
    };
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
  const tenantsFile = join(mkdtempSync(join(tmpdir(), "two-step-jit-")), "tenants.yaml");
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
});

function cookieValue(res: { headers: Record<string, unknown> }, name: string): string | undefined {
  const cookies = [res.headers["set-cookie"] ?? []].flat() as string[];
  return cookies.find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1).split(";", 1)[0];
}

/** Signs in from /auth/login to the callback's answer. `session` is the one the browser already has. */
async function signIn(query: Record<string, string>, session = "") {
  const login = await app.inject({
    method: "GET",
    url: `/auth/login?${new URLSearchParams(query)}`,
    headers: { cookie: `${SESSION_COOKIE}=${session}` },
  });
  const asked = new URL(String(login.headers.location)).searchParams;
  const state = asked.get("state") ?? "";
  const code = `code-${state}`;
  grants.set(code, { challenge: asked.get("code_challenge") ?? "", nonce: asked.get("nonce") ?? "" });
  // The session cookie is Strict, so it doesn't come back from Keycloak.
  const back = await app.inject({
    method: "GET",
    url: `/auth/callback?${new URLSearchParams({ state, code })}`,
    headers: { cookie: `${SIGN_IN_COOKIE}=${cookieValue(login, SIGN_IN_COOKIE) ?? ""}` },
  });
  return { asked, back, session: cookieValue(back, SESSION_COOKIE) ?? "" };
}
const me = async (session: string) =>
  (await app.inject({ method: "GET", url: "/auth/me", headers: { cookie: `${SESSION_COOKIE}=${session}`, "x-setpiece-csrf": "1" } })).statusCode;

test("jit round-trip: two-step sign-in replaces the session without it, and comes back to the same address with #two-step and no token", async () => {
  const before = await signIn({ return_to: "/organisation/people" });
  expect(await me(before.session)).toBe(200);

  const page = "/organisation/people/1b4e28ba-2fa1-41d2-883f-0016d3cca427?a=1%262&b=%23x#two-step";
  const after = await signIn({ return_to: page, two_step: "1" }, before.session);
  expect(after.asked.get("acr_values")).toBe("2");
  expect(after.asked.get("prompt")).toBe("login");
  expect(after.asked.get("code_challenge_method")).toBe("S256");
  expect(after.back.statusCode).toBe(302);
  expect(after.back.headers.location).toBe(page);
  expect(after.session).not.toBe(before.session);
  expect(await me(after.session)).toBe(200);
  expect(await me(before.session)).toBe(401);
  // Every token of the fake Keycloak ends in this signature.
  expect(JSON.stringify(after.back.headers) + after.back.body).not.toContain("c2lnbmF0dXJl");
});

test("jit open-redirect: a two-step sign-in never leaves the app's own pages, nor starts another sign-in", async () => {
  for (const returnTo of [
    "https://evil.example/#two-step",
    "//evil.example#two-step",
    "/\\evil.example#two-step",
    "/.//evil.example#two-step",
    "/auth/login?two_step=1#two-step",
  ]) {
    const { back } = await signIn({ return_to: returnTo, two_step: "1" });
    expect(back.statusCode, returnTo).toBe(302);
    expect(back.headers.location, returnTo).toBe("/");
  }
});
