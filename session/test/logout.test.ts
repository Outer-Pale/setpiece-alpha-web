import { createChassisLogger } from "@outer-pale/chassis-core";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, expect, test } from "vitest";
import { keycloakEndSession, signOut } from "../src/auth/logout.ts";
import type { PostForm, Tokens } from "../src/auth/refresh.ts";
import { memorySessionStore } from "../src/sessions.ts";

/** A fake Keycloak logout endpoint: records each body and answers as told. */
async function fakeLogoutEndpoint(answer: () => { status: number; body?: unknown; drop?: boolean }) {
  const app = Fastify();
  const bodies: Record<string, string>[] = [];
  app.addContentTypeParser("application/x-www-form-urlencoded", { parseAs: "string" }, (_req, body, done) =>
    done(null, Object.fromEntries(new URLSearchParams(body as string))),
  );
  app.post("/logout", async (request, reply) => {
    bodies.push(request.body as Record<string, string>);
    const a = answer();
    if (a.drop) {
      request.raw.socket.destroy();
      return reply.hijack();
    }
    return reply.code(a.status).send(a.body);
  });
  await app.listen({ port: 0, host: "127.0.0.1" });
  const { port } = app.server.address() as { port: number };
  return { app, bodies, url: `http://127.0.0.1:${port}/logout` };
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

async function setup(answer: Parameters<typeof fakeLogoutEndpoint>[0]) {
  const endpoint = await fakeLogoutEndpoint(answer);
  servers.push(endpoint.app);
  const lines: string[] = [];
  const logger = createChassisLogger({ service: "web-session", write: (l) => lines.push(l) });
  const sessions = memorySessionStore<Tokens>({ logger, idleMs: 1_800_000, absoluteMs: 36_000_000 });
  const session = sessions.create({ accessToken: "access-0", refreshToken: "refresh-0", expiresAt: Date.now() + 60_000 });
  const endKeycloakSession = keycloakEndSession({ post, logoutUrl: new URL(endpoint.url), clientId: "setpiece-alpha-web", clientSecret: "s3cret" });
  const end = signOut({ sessions, endKeycloakSession, logger });
  return { ...endpoint, sessions, session, lines, signOut: (id: string | undefined) => end(id, "127.0.0.1") };
}

test("logout clears the store and ends Keycloak's session on the back channel with the refresh token", async () => {
  const t = await setup(() => ({ status: 204 }));
  expect(await t.signOut(t.session.id)).toBe("signed-out");
  expect(t.sessions.get(t.session.id)).toBeUndefined();
  expect(t.bodies).toEqual([{ client_id: "setpiece-alpha-web", client_secret: "s3cret", refresh_token: "refresh-0" }]);
});

test("a refresh token Keycloak no longer knows means its session has already ended", async () => {
  const t = await setup(() => ({ status: 400, body: { error: "invalid_grant" } }));
  expect(await t.signOut(t.session.id)).toBe("signed-out");
  expect(t.sessions.get(t.session.id)).toBeUndefined();
});

test.each([
  ["a 500", () => ({ status: 500 })],
  ["a 400 that is not invalid_grant", () => ({ status: 400, body: { error: "unauthorized_client" } })],
  ["a dropped connection", () => ({ status: 0, drop: true })],
])("%s from Keycloak: the helper's session is still gone, and the answer says Keycloak's may not be", async (_n, answer) => {
  const t = await setup(answer);
  expect(await t.signOut(t.session.id)).toBe("keycloak-failed");
  expect(t.sessions.get(t.session.id)).toBeUndefined();
});

test("with no session cookie, or an empty one, logout is signed out and calls nobody", async () => {
  const t = await setup(() => ({ status: 204 }));
  expect(await t.signOut(undefined)).toBe("signed-out");
  expect(await t.signOut("")).toBe("signed-out");
  expect(t.bodies).toHaveLength(0);
});

test("signing out twice is safe: the second finds a session this process ended, and calls nobody", async () => {
  const t = await setup(() => ({ status: 204 }));
  expect(await t.signOut(t.session.id)).toBe("signed-out");
  expect(await t.signOut(t.session.id)).toBe("signed-out");
  expect(t.bodies).toHaveLength(1);
});

test("a cookie naming a session the helper no longer has (a restart) says Keycloak's may live on, and calls nobody", async () => {
  const t = await setup(() => ({ status: 204 }));
  expect(await t.signOut("gone-after-restart")).toBe("keycloak-failed");
  expect(t.bodies).toHaveLength(0);
  expect(t.lines.join("\n")).toContain("session.signout.unknown");
  expect(t.lines.join("\n")).not.toContain("gone-after-restart");
});

test("logs carry no token, secret or session id", async () => {
  const t = await setup(() => ({ status: 204 }));
  await t.signOut(t.session.id);
  const all = t.lines.join("\n");
  expect(all).toContain("session.signed_out");
  for (const secret of ["access-0", "refresh-0", "s3cret", t.session.id]) expect(all).not.toContain(secret);
});
