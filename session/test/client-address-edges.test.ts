import { mkdtempSync, writeFileSync } from "node:fs";
import { request as httpRequest } from "node:http";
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

// The browser's address on calls to Kong, in the cases where naming the wrong one would share or dodge a speed limit.
const ORIGIN = "https://alpha.example";
const CSRF = { "x-setpiece-csrf": "1", origin: ORIGIN };
const PROXY = "10.9.0.2";
const PROXIES = "10.9.0.0/24,fd00:9::/64";
let kong: Awaited<ReturnType<typeof fakeKong>>;
let app: FastifyInstance;

beforeEach(async () => {
  kong = await fakeKong();
});
afterEach(async () => {
  await app.close();
  await kong.close();
});

async function helper(trustedProxies: string, expiresInMs = 300_000): Promise<string> {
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
  const session = sessions.create({
    accessToken: "access-0", refreshToken: "refresh-0", expiresAt: Date.now() + expiresInMs,
    profile: { personId: "p", name: null, email: null, organisation: null },
  });
  return `${SESSION_COOKIE}=${session.id}`;
}

const last = (url: string) => url.split("?", 1)[0]!.split("/").at(-1);
const forwarded = () => kong.seen.map((s) => [last(s.url), s.headers["x-forwarded-for"]]);
const newTokens = JSON.stringify({ access_token: "access-1", refresh_token: "refresh-1", expires_in: 300 });
const json = { "content-type": "application/json" };

test("one browser using up its limit, faking addresses as it goes, leaves another browser's limit alone", async () => {
  const cookie = await helper(PROXIES);
  const counts = new Map<string, number>();
  kong.answer((req, res) => {
    const address = String(req.headers["x-forwarded-for"]);
    const count = (counts.get(address) ?? 0) + 1;
    counts.set(address, count);
    res.writeHead(count > 3 ? 429 : 200, json).end("{}");
  });
  const call = async (forwardedFor: string) =>
    (await app.inject({
      method: "GET", url: "/api/v1/examples", remoteAddress: PROXY, headers: { ...CSRF, cookie, "x-forwarded-for": forwardedFor },
    })).statusCode;
  const busy: number[] = [];
  // The proxy adds the real address after whatever the browser sent.
  for (let i = 1; i <= 5; i++) busy.push(await call(`198.51.100.${i}, 203.0.113.7`));
  expect(busy).toEqual([200, 200, 200, 429, 429]);
  expect(await call("203.0.113.8")).toBe(200);
});

test("a faked address on its own header line, or in another address header, never reaches Kong", async () => {
  const cookie = await helper("127.0.0.1/32");
  const base = await app.listen({ port: 0, host: "127.0.0.1" });
  const status = await new Promise<number | undefined>((resolve, reject) => {
    const req = httpRequest(
      `${base}/api/v1/examples`,
      {
        headers: {
          ...CSRF, cookie,
          "x-forwarded-for": ["198.51.100.1", "203.0.113.7"],
          "x-real-ip": "198.51.100.2",
          forwarded: "for=198.51.100.3",
        },
      },
      (res) => {
        res.resume();
        res.on("end", () => resolve(res.statusCode));
      },
    );
    req.on("error", reject);
    req.end();
  });
  expect(status).toBe(200);
  expect(forwarded()).toEqual([["examples", "203.0.113.7"]]);
  expect(JSON.stringify(kong.seen[0]!.headers)).not.toContain("198.51.100.");
});

test("a connection that isn't the trusted proxy can't name an address on refresh, sign-out or sign-in", async () => {
  const cookie = await helper(PROXIES, 0);
  kong.answer((req, res) => {
    res.writeHead(200, json).end(last(req.url) === "token" ? newTokens : "{}");
  });
  const direct = (address: string) => ({ remoteAddress: address, headers: { ...CSRF, "x-forwarded-for": "203.0.113.99" } });
  const one = direct("192.0.2.1");
  await app.inject({ ...one, method: "GET", url: "/api/v1/examples", headers: { ...one.headers, cookie } });
  const two = direct("192.0.2.2");
  await app.inject({ ...two, method: "POST", url: "/auth/logout", headers: { ...two.headers, cookie } });
  const three = direct("192.0.2.3");
  const login = await app.inject({ ...three, method: "GET", url: "/auth/login" });
  const state = new URL(String(login.headers.location)).searchParams.get("state");
  const signIn = String(login.headers["set-cookie"]).split(";")[0]!;
  await app.inject({ ...three, method: "GET", url: `/auth/callback?code=c&state=${state}`, headers: { ...three.headers, cookie: signIn } });
  expect(forwarded()).toEqual([
    ["token", "192.0.2.1"],
    ["examples", "192.0.2.1"],
    ["logout", "192.0.2.2"],
    ["token", "192.0.2.3"],
  ]);
});

test("the forced refresh and the repeat after Kong refuses a token name the browser's address", async () => {
  const cookie = await helper(PROXIES);
  kong.answer((req, res) => {
    if (last(req.url) === "token") return void res.writeHead(200, json).end(newTokens);
    if (req.headers.authorization === "Bearer access-0") {
      return void res.writeHead(401, { ...json, "www-authenticate": 'Bearer realm="setpiece"' }).end("{}");
    }
    res.writeHead(201, json).end("{}");
  });
  const res = await app.inject({
    method: "POST", url: "/api/v1/examples", remoteAddress: PROXY, payload: '{"name":"x"}',
    headers: { ...CSRF, ...json, cookie, "x-forwarded-for": "203.0.113.7" },
  });
  expect(res.statusCode).toBe(201);
  expect(forwarded()).toEqual([["examples", "203.0.113.7"], ["token", "203.0.113.7"], ["examples", "203.0.113.7"]]);
});

test("two addresses that share one refresh are each named on their own forward", async () => {
  const cookie = await helper(PROXIES, 0);
  kong.answer((req, res) => {
    if (last(req.url) !== "token") return void res.writeHead(200, json).end("{}");
    setTimeout(() => res.writeHead(200, json).end(newTokens), 200);
  });
  const call = (path: string, address: string) =>
    app.inject({ method: "GET", url: `/api/v1/${path}`, remoteAddress: PROXY, headers: { ...CSRF, cookie, "x-forwarded-for": address } });
  const answers = await Promise.all([call("first", "203.0.113.7"), call("second", "203.0.113.8")]);
  expect(answers.map((a) => a.statusCode)).toEqual([200, 200]);
  const calls = forwarded();
  expect(calls.filter(([path]) => path === "token")).toHaveLength(1);
  expect(calls).toContainEqual(["first", "203.0.113.7"]);
  expect(calls).toContainEqual(["second", "203.0.113.8"]);
});

test("the proxy is recognised on a dual-stack socket, over IPv6 and behind a second trusted hop", async () => {
  const cookie = await helper(PROXIES);
  const call = (remoteAddress: string, forwardedFor: string) =>
    app.inject({ method: "GET", url: "/api/v1/examples", remoteAddress, headers: { ...CSRF, cookie, "x-forwarded-for": forwardedFor } });
  await call("::ffff:10.9.0.2", "203.0.113.7");
  await call("fd00:9::2", "2001:db8::8");
  await call(PROXY, "198.51.100.1, 203.0.113.9, 10.9.0.5");
  expect(forwarded().map(([, address]) => address)).toEqual(["203.0.113.7", "2001:db8::8", "203.0.113.9"]);
});
