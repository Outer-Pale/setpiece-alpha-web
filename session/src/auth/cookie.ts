import type { FastifyReply, FastifyRequest } from "fastify";
import type { TokenFor } from "../api/forward.ts";
import type { Session, SessionData, SessionStore } from "../sessions.ts";

/** The session cookie: an opaque 256-bit id, never a token (AN-01, R1.5, RFC 10017 6.1.3.2). */
export const SESSION_COOKIE = "__Host-Http-setpiece_session";
/** Every call the app makes to the helper is a same-origin fetch, so Strict costs nothing (R1.5). No Max-Age. */
const SESSION_ATTRIBUTES = "HttpOnly; Secure; SameSite=Strict; Path=/";

/**
 * Binds a callback to the browser that started the sign-in: it holds the sign-in's state. Lax, because the
 * redirect back from Keycloak is a cross-site navigation (another scheme and port), which Strict would leave out.
 */
export const SIGN_IN_COOKIE = "__Host-Http-setpiece_signin";
const SIGN_IN_ATTRIBUTES = "HttpOnly; Secure; SameSite=Lax; Path=/";

/** One cookie's value from the request's Cookie header. */
export function readCookie(request: FastifyRequest, name: string): string | undefined {
  for (const part of (request.headers.cookie ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq !== -1 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return undefined;
}

export function setSessionCookie(reply: FastifyReply, id: string): void {
  reply.header("set-cookie", `${SESSION_COOKIE}=${id}; ${SESSION_ATTRIBUTES}`);
}

export function clearSessionCookie(reply: FastifyReply): void {
  reply.header("set-cookie", `${SESSION_COOKIE}=; Max-Age=0; ${SESSION_ATTRIBUTES}`);
}

export function setSignInCookie(reply: FastifyReply, state: string, maxAgeSeconds: number): void {
  reply.header("set-cookie", `${SIGN_IN_COOKIE}=${state}; Max-Age=${maxAgeSeconds}; ${SIGN_IN_ATTRIBUTES}`);
}

export function clearSignInCookie(reply: FastifyReply): void {
  reply.header("set-cookie", `${SIGN_IN_COOKIE}=; Max-Age=0; ${SIGN_IN_ATTRIBUTES}`);
}

/** The request's session, or undefined when it has no session cookie or the helper has no such session. */
export function sessionFrom(
  request: FastifyRequest,
  sessions: SessionStore<SessionData>,
): Session<SessionData> | undefined {
  const id = readCookie(request, SESSION_COOKIE);
  return id === undefined || id === "" ? undefined : sessions.get(id);
}

/** The answer for a request with no live session: the cookie cleared and a 401 `unauthenticated` Problem. */
export function lapsed(reply: FastifyReply): FastifyReply {
  clearSessionCookie(reply);
  return reply
    .code(401)
    .header("cache-control", "no-store")
    .type("application/problem+json")
    .send({ type: "about:blank", title: "Unauthorized", status: 401, code: "unauthenticated" });
}

/**
 * The /api forward's token source (D-5): the session's access token, or "lapsed" with the cookie cleared.
 * Refreshing an expired token is OP-436's.
 */
export function sessionToken(sessions: SessionStore<SessionData>): TokenFor {
  return async (request, reply) => {
    const session = sessionFrom(request, sessions);
    if (session === undefined) {
      clearSessionCookie(reply);
      return "lapsed";
    }
    return session.data.accessToken;
  };
}
