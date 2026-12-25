import { createChassisLogger } from "@outer-pale/chassis-core";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, expect, test } from "vitest";
import { keycloakRefreshGrant, tokenSource, type PostForm, type Tokens } from "../src/auth/refresh.ts";
import { memorySessionStore } from "../src/sessions.ts";

/** A fake Keycloak token endpoint: counts calls, records bodies, and answers as told. */
async function fakeTokenEndpoint(answer: (n: number) => { status: number; body?: unknown; delayMs?: number; drop?: boolean }) {
  const app = Fastify();
  const bodies: Record<string, string>[] = [];
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, body, done) =>
    done(null, Object.fromEntries(new URLSearchParams(body as string))),
  );
  app.post("/token", async (request, reply) => {
    bodies.push(request.body as Record<string, string>);
    const a = answer(bodies.length);
    if (a.delayMs) await new Promise((r) => setTimeout(r, a.delayMs));
    if (a.drop) {
      request.raw.socket.destroy();
      return reply.hijack();
    }
    return reply.code(a.status).send(a.body);
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const { port } = app.server.address() as { port: number };
  return { app, bodies, url: `http://127.0.0.1:${port}/token` };
}

/** Stands in for the helper's form POST (callback.ts's postForm) in these tests: plain HTTP, rejects on a network failure. */
const post: PostForm = async (url, form) => {
  const response = await fetch(url, { method: "POST", body: form });
  return { status: response.status, body: await response.json().catch(() => undefined) };
};

const servers: FastifyInstance[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => s.close()));
});

const fresh = (n: number) => ({ status: 200, body: { access_token: `access-${n}`, refresh_token: `refresh-${n}`, expires_in: 60, token_type: "Bearer" } });

async function setup(answer: Parameters<typeof fakeTokenEndpoint>[0], expiresInMs: number) {
  const endpoint = await fakeTokenEndpoint(answer);
  servers.push(endpoint.app);
  const lines: string[] = [];
  let now = 1_000_000;
  const clock = () => now;
  const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
  const sessions = memorySessionStore<Tokens & { profile: string }>({ logger, clock, idleMs: 1_800_000, absoluteMs: 36_000_000 });
  const session = sessions.create({ accessToken: "access-0", refreshToken: "refresh-0", expiresAt: now + expiresInMs, profile: "p" });
  const refresh = keycloakRefreshGrant({ post, tokenUrl: new URL(endpoint.url), clientId: "setpiece-alpha-web", clientSecret: "s3cret" });
  const source = tokenSource({ sessions, refresh, logger, clock });
  const tokenFor = (id: string, opts?: { refused?: string }) => source(id, "127.0.0.1", opts);
  return { ...endpoint, sessions, session, tokenFor, lines, advance: (ms: number) => (now += ms) };
}

test("ten concurrent requests on an expired token make exactly one call to the token endpoint", async () => {
  const t = await setup((n) => ({ ...fresh(n), delayMs: 200 }), -1_000);
  const results = await Promise.all(Array.from({ length: 10 }, () => t.tokenFor(t.session.id)));
  expect(t.bodies).toHaveLength(1);
  expect(results).toEqual(Array(10).fill("access-1"));
  expect(t.bodies[0]).toEqual({
    grant_type: "refresh_token",
    refresh_token: "refresh-0",
    client_id: "setpiece-alpha-web",
    client_secret: "s3cret",
  });
  expect(t.sessions.get(t.session.id)?.data).toEqual({
    accessToken: "access-1",
    refreshToken: "refresh-1",
    expiresAt: 1_000_000 + 60_000,
    profile: "p",
  });
});

test("the stored token is used while more than 10 s is left, and refreshed at 9 s", async () => {
  const t = await setup(fresh, 11_000);
  expect(await t.tokenFor(t.session.id)).toBe("access-0");
  expect(t.bodies).toHaveLength(0);
  t.advance(2_000);
  expect(await t.tokenFor(t.session.id)).toBe("access-1");
  expect(t.bodies).toHaveLength(1);
});

test("each refresh sends the newest refresh token, so rotation would hold", async () => {
  const t = await setup(fresh, -1);
  await t.tokenFor(t.session.id);
  t.advance(61_000);
  expect(await t.tokenFor(t.session.id)).toBe("access-2");
  expect(t.bodies.map((b) => b.refresh_token)).toEqual(["refresh-0", "refresh-1"]);
});

test("a refused token that looks valid is refreshed; once a newer one is stored, it is returned without a call", async () => {
  const t = await setup(fresh, 50_000);
  expect(await t.tokenFor(t.session.id, { refused: "access-0" })).toBe("access-1");
  expect(t.bodies).toHaveLength(1);
  // A second request that was refused with the old token, arriving after the refresh finished.
  expect(await t.tokenFor(t.session.id, { refused: "access-0" })).toBe("access-1");
  expect(t.bodies).toHaveLength(1);
});

test("invalid_grant ends the session: lapsed, and the store no longer has it", async () => {
  const t = await setup(() => ({ status: 400, body: { error: "invalid_grant", error_description: "Session not active" } }), -1);
  expect(await t.tokenFor(t.session.id)).toBe("lapsed");
  expect(t.sessions.get(t.session.id)).toBeUndefined();
  expect(await t.tokenFor(t.session.id)).toBe("lapsed");
  expect(t.bodies).toHaveLength(1);
});

test.each([
  ["a 503", () => ({ status: 503, body: "upstream down" })],
  ["a 400 that is not invalid_grant", () => ({ status: 400, body: { error: "invalid_client" } })],
  ["a 200 without tokens", () => ({ status: 200, body: { nope: true } })],
  ["a dropped connection", () => ({ status: 0, drop: true })],
])("%s keeps the session and answers unavailable", async (_name, answer) => {
  const t = await setup(answer, -1);
  expect(await t.tokenFor(t.session.id)).toBe("unavailable");
  expect(t.sessions.get(t.session.id)?.data.refreshToken).toBe("refresh-0");
});

test("a session signed out while its refresh runs stays signed out", async () => {
  const t = await setup((n) => ({ ...fresh(n), delayMs: 100 }), -1);
  const pending = t.tokenFor(t.session.id);
  t.sessions.destroy(t.session.id);
  expect(await pending).toBe("lapsed");
  expect(t.sessions.get(t.session.id)).toBeUndefined();
});

test("an unknown session is lapsed without a call", async () => {
  const t = await setup(fresh, 60_000);
  expect(await t.tokenFor("not-a-session")).toBe("lapsed");
  expect(t.bodies).toHaveLength(0);
});

test("logs name the session by hash and never carry a token or the secret", async () => {
  const t = await setup(fresh, -1);
  await t.tokenFor(t.session.id);
  const all = t.lines.join("\n");
  expect(all).toContain("session.refreshed");
  for (const secret of ["access-0", "access-1", "refresh-0", "refresh-1", "s3cret", t.session.id]) expect(all).not.toContain(secret);
});
