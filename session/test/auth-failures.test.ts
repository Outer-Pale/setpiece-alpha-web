import { mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import { afterAll, afterEach, beforeAll, expect, test } from "vitest";
import { registerRoutes } from "../src/routes.ts";
import { buildApp } from "../src/server.ts";
import { memorySessionStore, type SessionData } from "../src/sessions.ts";

const PUBLIC_URL = "https://keycloak.test:8443";
const ISSUER = `${PUBLIC_URL}/realms/setpiece`;
const ORIGIN = "http://localhost:4000";
const CLIENT_ID = "setpiece-alpha-web";
const SESSION_COOKIE = "__Host-Http-setpiece_session";
const SIGN_IN_COOKIE = "__Host-Http-setpiece_signin";

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = (claims: unknown) => `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.c2lnbmF0dXJl`;

// The fake token endpoint answers whatever the test sets; it reads the form so the test can build an ID token.
let handler: (form: URLSearchParams, res: ServerResponse, req: IncomingMessage) => void;
let as: Server;
let asUrl: string;
let lastNonce = "";

beforeAll(async () => {
  as = createServer((req, res) => {
    let body = "";
    req.on("data", (c: Buffer) => (body += c.toString()));
    req.on("end", () => handler(new URLSearchParams(body), res, req));
  });
  await new Promise<void>((resolve) => as.listen(0, "127.0.0.1", resolve));
  const address = as.address();
  if (address === null || typeof address === "string") throw new Error("no address");
  asUrl = `http://127.0.0.1:${address.port}`;
});
afterAll(() => new Promise((resolve) => as.close(resolve)));

const lines: string[] = [];
const apps: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

async function helper(kongUrl: string): Promise<FastifyInstance> {
  const dir = mkdtempSync(join(tmpdir(), "auth-failures-"));
  const tenantsFile = join(dir, "tenants.yaml");
  writeFileSync(tenantsFile, "tenants:\n  - alias: dev\n    name: Development\n");
  const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
  const a = await buildApp(logger, createLifecycle());
  registerRoutes(a, {
    logger,
    sessions: memorySessionStore<SessionData>({ logger, idleMs: 1_800_000, absoluteMs: 36_000_000 }),
    settings: {
      port: 0,
      host: "127.0.0.1",
      logLevel: "info" as never,
      publicUrl: PUBLIC_URL,
      kongUrl,
      origin: ORIGIN,
      clientId: CLIENT_ID,
      tenantsFile,
      sessionIdleSeconds: 1800,
      trustedProxies: "", supportContact: "", sessionMaxSeconds: 36000,
    },
    tokenFor: async () => "lapsed",
    secret: (name) => {
      if (name === "keycloak_alpha_web_secret") return "client-secret-for-tests";
      throw new Error(`no secret ${name}`);
    },
  });
  apps.push(a);
  return a;
}

function cookies(res: { headers: Record<string, unknown> }): string[] {
  const h = res.headers["set-cookie"];
  return h === undefined ? [] : Array.isArray(h) ? (h as string[]) : [h as string];
}

/** /auth/login, then the callback with that browser's state and cookie. */
async function signIn(app: FastifyInstance) {
  const login = await app.inject({ method: "GET", url: "/auth/login?return_to=/examples" });
  const location = new URL(String(login.headers.location));
  const state = location.searchParams.get("state") ?? "";
  lastNonce = location.searchParams.get("nonce") ?? "";
  return app.inject({
    method: "GET",
    url: `/auth/callback?state=${encodeURIComponent(state)}&code=some-code`,
    headers: { cookie: `${SIGN_IN_COOKIE}=${state}` },
  });
}

function expectPage(res: Awaited<ReturnType<typeof signIn>>, status: number, title: string) {
  expect(res.statusCode).toBe(status);
  expect(res.headers["content-type"]).toMatch(/^text\/html/);
  expect(res.body).toContain(title);
  expect(res.body).not.toMatch(/<script/i);
  expect(cookies(res).some((c) => c.startsWith(`${SESSION_COOKIE}=`) && !/Max-Age=0/.test(c))).toBe(false);
}

const goodClaims = () => ({
  iss: ISSUER,
  aud: CLIENT_ID,
  azp: CLIENT_ID,
  sub: "person-1",
  nonce: lastNonce,
  exp: Math.floor(Date.now() / 1000) + 300,
});
const tokens = (idToken: string) => ({
  access_token: jwt({ sub: "person-1", typ: "Bearer" }),
  refresh_token: jwt({ typ: "Refresh" }),
  id_token: idToken,
  expires_in: 60,
  token_type: "Bearer",
});

test("an unreachable token endpoint, or one answering 5xx with an HTML page, gives the 503 unavailable page", async () => {
  // A port that was open and is now closed: connection refused.
  const closed = createServer();
  await new Promise<void>((resolve) => closed.listen(0, "127.0.0.1", resolve));
  const port = (closed.address() as { port: number }).port;
  await new Promise((resolve) => closed.close(resolve));
  expectPage(await signIn(await helper(`http://127.0.0.1:${port}`)), 503, "Temporarily unavailable");

  for (const status of [500, 502, 504]) {
    handler = (_form, res) => res.writeHead(status, { "content-type": "text/html" }).end("<html>bad gateway</html>");
    expectPage(await signIn(await helper(asUrl)), 503, "Temporarily unavailable");
  }
});

test("a token endpoint 4xx, or a 200 that isn't a token response, gives the 400 sign-in page", async () => {
  const answers: [number, string][] = [
    [400, JSON.stringify({ error: "invalid_grant" })],
    [401, JSON.stringify({ error: "invalid_grant" })],
    [400, JSON.stringify({ error: "invalid_request" })],
    [401, "not json"],
    [200, "<html>a captive portal</html>"],
    [200, JSON.stringify({ access_token: "x" })],
  ];
  for (const [status, body] of answers) {
    handler = (_form, res) => res.writeHead(status, { "content-type": "application/json" }).end(body);
    expectPage(await signIn(await helper(asUrl)), 400, "Sign-in didn't work");
  }
});

test("Keycloak rejecting the helper's own client gives the 503 unavailable page and logs the client error, not the secret", async () => {
  const answers: [number, string][] = [
    [401, "invalid_client"],
    [400, "invalid_client"],
    [400, "unauthorized_client"],
    [401, "unauthorized_client"],
  ];
  for (const [status, error] of answers) {
    const before = lines.length;
    handler = (_form, res) =>
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ error, error_description: "Invalid client or Invalid client credentials" }));
    expectPage(await signIn(await helper(asUrl)), 503, "Temporarily unavailable");
    const logged = lines.slice(before).join("\n");
    expect(logged).toContain('"event":"signin.failed"');
    expect(logged).toContain(error);
    expect(logged).not.toContain("client-secret-for-tests");
    expect(logged).not.toContain("Invalid client credentials");
  }
});

test("Kong rate-limiting the token call gives the 503 unavailable page, not the 400 sign-in page (OP-461)", async () => {
  const bodies = [JSON.stringify({ message: "API rate limit exceeded" }), ""];
  for (const body of bodies) {
    handler = (_form, res) => res.writeHead(429, { "content-type": "application/json" }).end(body);
    expectPage(await signIn(await helper(asUrl)), 503, "Temporarily unavailable");
  }
});

test("a malformed ID token gives the 400 sign-in page, not a 500, and no token reaches the page or the logs", async () => {
  const before = lines.length;
  const bad: (() => string)[] = [
    () => `${b64({ alg: "RS256" })}.${b64(null)}.c2ln`,
    () => `${b64({ alg: "RS256" })}.${b64([1, 2])}.c2ln`,
    () => `${b64({ alg: "RS256" })}.${b64("a string")}.c2ln`,
    () => `${b64({ alg: "RS256" })}.not!base64-json.c2ln`,
    () => "",
    () => jwt({ ...goodClaims(), exp: String(Math.floor(Date.now() / 1000) + 300) }),
    () => jwt({ ...goodClaims(), aud: [CLIENT_ID, "other"], azp: undefined }),
    () => jwt({ ...goodClaims(), sub: "" }),
  ];
  for (const idToken of bad) {
    handler = (_form, res) => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(tokens(idToken())));
    const res = await signIn(await helper(asUrl));
    expectPage(res, 400, "Sign-in didn't work");
    expect(res.body).not.toContain("eyJ");
    expect(JSON.stringify(res.headers)).not.toContain("eyJ");
  }
  expect(lines.slice(before).join("\n")).not.toContain("eyJ");
});
