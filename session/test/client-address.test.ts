import { mkdtempSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createChassisLogger, createLifecycle } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import { afterEach, beforeEach, expect, test } from "vitest";
import { SESSION_COOKIE } from "../src/auth/cookie.ts";
import { tokenForRequest } from "../src/auth/refresh.ts";
import { registerRoutes, type RouteContext } from "../src/routes.ts";
import { buildApp } from "../src/server.ts";
import { memorySessionStore, type SessionData } from "../src/sessions.ts";
import { fakeKong } from "./fixtures/fake-kong.ts";
import { start } from "./process.ts";

// Kong limits speed per client address, so every call the helper makes for a browser names that browser's address.
// The test's own connection (127.0.0.1) plays Coolify's proxy where it is trusted.
const ORIGIN = "https://alpha.example";
const CSRF = { "x-setpiece-csrf": "1", origin: ORIGIN };
let kong: Awaited<ReturnType<typeof fakeKong>>;
let app: FastifyInstance | undefined;

beforeEach(async () => {
  kong = await fakeKong();
});
afterEach(async () => {
  await app?.close();
  app = undefined;
  await kong.close();
});

async function helper(trustedProxies: string, expiresInMs = 300_000) {
  const logger = createChassisLogger({ service: "web-session", write: () => {} });
  const tenantsFile = join(mkdtempSync(join(tmpdir(), "tenants-")), "tenants.yaml");
  writeFileSync(tenantsFile, "tenants:\n  - alias: dev\n    name: Development\n");
  app = await buildApp(logger, createLifecycle(), trustedProxies);
  const sessions = memorySessionStore<SessionData>({ logger, idleMs: 1_800_000, absoluteMs: 36_000_000 });
  const settings: RouteContext["settings"] = {
    port: 0, host: "127.0.0.1", origin: ORIGIN, kongUrl: kong.url, trustedProxies,
    logLevel: "info" as RouteContext["settings"]["logLevel"], publicUrl: "https://keycloak.example",
    clientId: "setpiece-alpha-web", tenantsFile, sessionIdleSeconds: 1800, supportContact: "", sessionMaxSeconds: 36000,
  };
  const shared = { logger, settings, sessions, secret: () => "s3cret" };
  registerRoutes(app, { ...shared, tokenFor: tokenForRequest(shared) });
  const base = await app.listen({ port: 0, host: "127.0.0.1" });
  const session = sessions.create({
    accessToken: "access-0", refreshToken: "refresh-0", expiresAt: Date.now() + expiresInMs,
    profile: { personId: "p", name: null, email: null, organisation: null },
  });
  return { base, cookie: `${SESSION_COOKIE}=${session.id}` };
}

const forwarded = () => kong.seen.map((s) => [s.url.split("/").at(-1), s.headers["x-forwarded-for"]]);

test("with no trusted proxy, /api names the address that connected and ignores X-Forwarded-For", async () => {
  const { base, cookie } = await helper("");
  const res = await fetch(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie, "x-forwarded-for": "203.0.113.7" } });
  expect(res.status).toBe(200);
  expect(forwarded()).toEqual([["examples", "127.0.0.1"]]);
});

test("behind a trusted proxy, two browsers are named by their own addresses", async () => {
  const { base, cookie } = await helper("10.9.0.0/24,127.0.0.1/32");
  for (const address of ["203.0.113.7", "2001:db8::8"]) {
    await fetch(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie, "x-forwarded-for": address } });
  }
  expect(forwarded()).toEqual([["examples", "203.0.113.7"], ["examples", "2001:db8::8"]]);
});

test("an address the browser put in front of the proxy's is ignored", async () => {
  const { base, cookie } = await helper("127.0.0.1/32");
  await fetch(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie, "x-forwarded-for": "198.51.100.1, 127.0.0.1, 203.0.113.7" } });
  expect(forwarded()).toEqual([["examples", "203.0.113.7"]]);
});

test("a connection from outside the trusted proxies can't name an address", async () => {
  const { base, cookie } = await helper("10.9.0.0/24");
  await fetch(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie, "x-forwarded-for": "203.0.113.7" } });
  expect(forwarded()).toEqual([["examples", "127.0.0.1"]]);
});

test("the refresh, sign-out and sign-in calls to Keycloak name the browser's address too", async () => {
  const { base, cookie } = await helper("127.0.0.1/32", 0);
  kong.answer((req, res) => {
    const body = req.url.endsWith("/token") ? { access_token: "access-1", refresh_token: "refresh-1", expires_in: 300 } : { items: [] };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(body));
  });
  const from = (address: string) => ({ ...CSRF, "x-forwarded-for": address });
  await fetch(`${base}/api/v1/examples`, { headers: { ...from("203.0.113.1"), cookie } });
  await fetch(`${base}/auth/logout`, { method: "POST", headers: { ...from("203.0.113.2"), cookie } });
  const login = await fetch(`${base}/auth/login`, { redirect: "manual", headers: from("203.0.113.3") });
  const state = new URL(login.headers.get("location")!).searchParams.get("state");
  const signIn = login.headers.get("set-cookie")!.split(";")[0]!;
  await fetch(`${base}/auth/callback?code=c&state=${state}`, { headers: { ...from("203.0.113.3"), cookie: signIn } });
  expect(forwarded()).toEqual([
    ["token", "203.0.113.1"],
    ["examples", "203.0.113.1"],
    ["logout", "203.0.113.2"],
    ["token", "203.0.113.3"],
  ]);
});

test("a browser that leaves while its token is refreshed still has its address on the forward", async () => {
  const { base, cookie } = await helper("", 0);
  let left: () => void = () => {};
  const gone = new Promise<void>((resolve) => (left = resolve));
  kong.answer((req, res) => {
    if (!req.url.endsWith("/token")) return void res.writeHead(200, { "content-type": "application/json" }).end("{}");
    browser.destroy();
    void gone.then(() => setTimeout(() => {
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ access_token: "a", refresh_token: "r", expires_in: 300 }));
    }, 50));
  });
  const browser = httpRequest(`${base}/api/v1/examples`, { headers: { ...CSRF, cookie } });
  browser.on("error", () => {});
  browser.on("close", () => left());
  browser.end();
  await expect.poll(forwarded).toEqual([["token", "127.0.0.1"], ["examples", "127.0.0.1"]]);
});

test("a sign-out whose connection was reset still ends Keycloak's session, with no address named", async () => {
  const { base, cookie } = await helper("");
  const socket = connect(Number(new URL(base).port), "127.0.0.1", () => {
    socket.write(`POST /auth/logout HTTP/1.1\r\nhost: x\r\norigin: ${ORIGIN}\r\nx-setpiece-csrf: 1\r\ncookie: ${cookie}\r\ncontent-length: 0\r\n\r\n`, () =>
      socket.resetAndDestroy());
  });
  await expect.poll(forwarded).toEqual([["logout", undefined]]);
});

test("a trusted proxy that isn't an address or a range stops the process and names the setting", async () => {
  const p = start("src/main.ts", { TRUSTED_PROXIES: "coolify-proxy" });
  expect(await p.exited).not.toBe(0);
  expect(p.output()).toContain("/trustedProxies");
});
