import type { ChassisLogger } from "@outer-pale/chassis-core";
import { idHash, type SessionStore } from "../sessions.ts";
import { TOKEN_TIMEOUT_MS, type Tokens } from "./refresh.ts";

/** Ends the person's Keycloak session from the helper. True when Keycloak's session is gone. */
export type EndKeycloakSession = (refreshToken: string) => Promise<boolean>;

/**
 * R1.3's back-channel logout: the helper posts its client credentials and the session's refresh token to
 * Keycloak's logout endpoint, so no token passes through the browser. 204 ends the SSO session. 400 invalid_grant
 * means the refresh token, so the session, has already ended. Anything else, a timeout or a network failure is
 * not signed out.
 */
export function keycloakEndSession(options: {
  logoutUrl: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
}): EndKeycloakSession {
  const doFetch = options.fetch ?? fetch;
  return async (refreshToken) => {
    try {
      const response = await doFetch(options.logoutUrl, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: options.clientId, client_secret: options.clientSecret, refresh_token: refreshToken }),
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
      if (response.ok) return true;
      const body = (await response.json().catch(() => undefined)) as { error?: unknown } | undefined;
      return response.status === 400 && body?.error === "invalid_grant";
    } catch {
      return false;
    }
  };
}

/**
 * Signs a session out: the helper's session goes first, whatever Keycloak says, then Keycloak's. "keycloak-failed"
 * means the helper's session is gone but Keycloak's may live on (502 logout-failed). With no session there is
 * nothing to end, so signing out twice is safe.
 */
export function signOut<T extends Tokens>(options: {
  sessions: SessionStore<T>;
  endKeycloakSession: EndKeycloakSession;
  logger: Pick<ChassisLogger, "info" | "warn">;
}): (sessionId: string | undefined) => Promise<"signed-out" | "keycloak-failed"> {
  const { sessions, endKeycloakSession, logger } = options;
  return async (id) => {
    const session = id === undefined ? undefined : sessions.get(id);
    if (id === undefined || session === undefined) return "signed-out";
    sessions.destroy(id);
    if (await endKeycloakSession(session.data.refreshToken)) {
      logger.info({ event: "session.signed_out", session: idHash(id) }, "signed out");
      return "signed-out";
    }
    logger.warn({ event: "session.signout.keycloak_failed", session: idHash(id) }, "Keycloak did not end its session");
    return "keycloak-failed";
  };
}
