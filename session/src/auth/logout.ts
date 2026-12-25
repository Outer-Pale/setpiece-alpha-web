import type { ChassisLogger } from "@outer-pale/chassis-core";
import type { FastifyInstance } from "fastify";
import type { RouteContext } from "../routes.ts";
import { idHash, type SessionStore } from "../sessions.ts";
import { postForm } from "./callback.ts";
import { clearSessionCookie, readCookie, SESSION_COOKIE } from "./cookie.ts";
import type { PostForm, Tokens } from "./refresh.ts";

/** Ends the person's Keycloak session from the helper, for the browser at `address`. True when Keycloak's session is gone. */
export type EndKeycloakSession = (refreshToken: string, address: string | undefined) => Promise<boolean>;

/**
 * R1.3's back-channel logout: the helper posts its client credentials and the session's refresh token to
 * Keycloak's logout endpoint, so no token passes through the browser. 204 ends the SSO session. 400 invalid_grant
 * means the refresh token, so the session, has already ended. Anything else, a timeout or a network failure is
 * not signed out.
 */
export function keycloakEndSession(options: {
  logoutUrl: URL;
  clientId: string;
  clientSecret: string;
  post: PostForm;
}): EndKeycloakSession {
  return async (refreshToken, address) => {
    try {
      const { status, body } = await options.post(
        options.logoutUrl,
        new URLSearchParams({ client_id: options.clientId, client_secret: options.clientSecret, refresh_token: refreshToken }),
        address,
      );
      if (status >= 200 && status < 300) return true;
      return status === 400 && (body as { error?: unknown } | undefined)?.error === "invalid_grant";
    } catch {
      return false;
    }
  };
}

/**
 * Signs a session out: the helper's session goes first, whatever Keycloak says, then Keycloak's. "keycloak-failed"
 * means the helper's session is gone but Keycloak's may live on (502 logout-failed). With no cookie, or one for a
 * session this process already ended (signed out, or lapsed in step with Keycloak's own limits), there is nothing to
 * end. A cookie naming a session this process never had (sessions are lost on restart) is "keycloak-failed" too: the
 * helper holds no refresh token to end Keycloak's session with, so the person is told to sign in and out again
 * (OP-459).
 */
export function signOut<T extends Tokens>(options: {
  sessions: SessionStore<T>;
  endKeycloakSession: EndKeycloakSession;
  logger: Pick<ChassisLogger, "info" | "warn">;
}): (sessionId: string | undefined, address: string | undefined) => Promise<"signed-out" | "keycloak-failed"> {
  const { sessions, endKeycloakSession, logger } = options;
  return async (id, address) => {
    const session = id === undefined ? undefined : sessions.get(id);
    if (id === undefined || id === "") return "signed-out";
    if (session === undefined) {
      if (sessions.ended(id)) return "signed-out";
      logger.warn({ event: "session.signout.unknown", session: idHash(id) }, "no session to sign out; Keycloak's may live on");
      return "keycloak-failed";
    }
    sessions.destroy(id);
    if (await endKeycloakSession(session.data.refreshToken, address)) {
      logger.info({ event: "session.signed_out", session: idHash(id) }, "signed out");
      return "signed-out";
    }
    logger.warn({ event: "session.signout.keycloak_failed", session: idHash(id) }, "Keycloak did not end its session");
    return "keycloak-failed";
  };
}

/**
 * POST /auth/logout (R1 browser contract): 204 once both sessions are gone, and the web app goes to /signed-out
 * itself. 502 logout-failed when Keycloak's session may live on. The cookie is cleared either way. The CSRF hook
 * (OP-431) guards this path: the custom header and the helper's Origin.
 */
export function logoutRoute(app: FastifyInstance, context: RouteContext): void {
  const endSession = signOut({
    sessions: context.sessions,
    logger: context.logger,
    endKeycloakSession: keycloakEndSession({
      logoutUrl: new URL(`${context.settings.kongUrl}/realms/setpiece/protocol/openid-connect/logout`),
      clientId: context.settings.clientId,
      clientSecret: context.secret("keycloak_alpha_web_secret"),
      post: postForm,
    }),
  });
  app.post("/auth/logout", async (request, reply) => {
    const result = await endSession(readCookie(request, SESSION_COOKIE), request.ip);
    clearSessionCookie(reply);
    reply.header("cache-control", "no-store");
    if (result === "signed-out") return reply.code(204).send();
    return reply
      .code(502)
      .type("application/problem+json")
      .send({ type: "about:blank", title: "Bad Gateway", status: 502, code: "logout-failed" });
  });
}
