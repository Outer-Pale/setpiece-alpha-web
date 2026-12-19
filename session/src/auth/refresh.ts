import type { ChassisLogger } from "@outer-pale/chassis-core";
import { idHash, type SessionStore } from "../sessions.ts";

/** The token fields of a session (OP-430 keeps them with the profile). expiresAt is epoch ms. */
export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

/** What the forward gets: a token to send, "lapsed" (the session is gone) or "unavailable" (try again later). */
export type TokenResult = string | "lapsed" | "unavailable";

/** One refresh grant against the token endpoint. "lapsed" only for invalid_grant; anything else is "unavailable". */
export type RefreshGrant = (refreshToken: string) => Promise<Omit<Tokens, "expiresAt"> & { expiresIn: number } | "lapsed" | "unavailable">;

/** A token is used only while more than this is left on it: above edge-auth's 5 s clock tolerance. */
export const MARGIN_MS = 10_000;
/** The helper gives up on the token endpoint after this; a slow Keycloak is "unavailable", not a lapse. */
export const TOKEN_TIMEOUT_MS = 5_000;

/**
 * Keycloak's refresh grant as a confidential client (R1.2), with the secret in the body as R1 ran it. Keycloak
 * answers 400 invalid_grant for an expired, revoked or ended session; any other answer, a timeout or a network
 * failure keeps the session, so a short Keycloak outage doesn't sign everyone out (T2-04 plan, Assessment 3).
 */
export function keycloakRefreshGrant(options: {
  tokenUrl: string;
  clientId: string;
  clientSecret: string;
  fetch?: typeof fetch;
}): RefreshGrant {
  const doFetch = options.fetch ?? fetch;
  return async (refreshToken) => {
    let response: Response;
    try {
      response = await doFetch(options.tokenUrl, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          client_id: options.clientId,
          client_secret: options.clientSecret,
        }),
        signal: AbortSignal.timeout(TOKEN_TIMEOUT_MS),
      });
    } catch {
      return "unavailable";
    }
    const body = (await response.json().catch(() => undefined)) as Record<string, unknown> | undefined;
    if (response.status === 400 && body?.error === "invalid_grant") return "lapsed";
    if (
      !response.ok ||
      typeof body?.access_token !== "string" ||
      typeof body.refresh_token !== "string" ||
      typeof body.expires_in !== "number"
    ) {
      return "unavailable";
    }
    return { accessToken: body.access_token, refreshToken: body.refresh_token, expiresIn: body.expires_in };
  };
}

/**
 * The access token for a session, refreshed on demand: when less than MARGIN_MS is left, or when forced (Kong
 * refused the token). One refresh at a time per session: concurrent callers share it, so a refresh token is never
 * sent twice, which keeps working if the realm turns on rotation. The newest refresh token is always kept.
 */
export function tokenSource<T extends Tokens>(options: {
  sessions: SessionStore<T>;
  refresh: RefreshGrant;
  logger: Pick<ChassisLogger, "info" | "warn">;
  clock?: () => number;
}): (sessionId: string, opts?: { force?: boolean }) => Promise<TokenResult> {
  const { sessions, refresh, logger } = options;
  const clock = options.clock ?? Date.now;
  const inFlight = new Map<string, Promise<TokenResult>>();

  async function renew(id: string, data: T): Promise<TokenResult> {
    const result = await refresh(data.refreshToken);
    if (result === "lapsed") {
      sessions.destroy(id);
      logger.info({ event: "session.refresh.lapsed", session: idHash(id) }, "refresh refused; session ended");
      return "lapsed";
    }
    if (result === "unavailable") {
      logger.warn({ event: "session.refresh.unavailable", session: idHash(id) }, "token endpoint unavailable; session kept");
      return "unavailable";
    }
    const expiresAt = clock() + result.expiresIn * 1000;
    // False when the session was signed out or lapsed while the refresh ran: it stays gone.
    if (!sessions.update(id, { ...data, accessToken: result.accessToken, refreshToken: result.refreshToken, expiresAt })) {
      return "lapsed";
    }
    logger.info({ event: "session.refreshed", session: idHash(id), expires_at: new Date(expiresAt).toISOString() }, "refreshed");
    return result.accessToken;
  }

  return async (id, opts) => {
    const pending = inFlight.get(id);
    if (pending !== undefined) return pending;
    const session = sessions.get(id);
    if (session === undefined) return "lapsed";
    if (!opts?.force && session.data.expiresAt - clock() > MARGIN_MS) return session.data.accessToken;
    const promise = renew(id, session.data).finally(() => inFlight.delete(id));
    inFlight.set(id, promise);
    return promise;
  };
}
