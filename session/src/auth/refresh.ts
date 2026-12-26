import type { ChassisLogger } from "@outer-pale/chassis-core";
import type { TokenFor } from "../api/forward.ts";
import type { RouteContext } from "../routes.ts";
import { idHash, type SessionStore } from "../sessions.ts";
import { postForm } from "./callback.ts";
import { clearSessionCookie, readCookie, SESSION_COOKIE } from "./cookie.ts";

/** The token fields of a session (OP-430 keeps them with the profile). expiresAt is epoch ms. */
export interface Tokens {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
}

/** What the forward gets: a token to send, "lapsed" (the session is gone) or "unavailable" (try again later). */
export type TokenResult = string | "lapsed" | "unavailable";

/** One refresh grant against the token endpoint, for the browser at `address`. "lapsed" only for invalid_grant; anything else is "unavailable". */
export type RefreshGrant = (refreshToken: string, address: string | undefined) => Promise<Omit<Tokens, "expiresAt"> & { expiresIn: number } | "lapsed" | "unavailable">;

/** A token is used only while more than this is left on it: above edge-auth's 5 s clock tolerance. */
export const MARGIN_MS = 10_000;

/** POSTs a form to Keycloak through Kong for the browser at `address` and parses the JSON answer; rejects when Keycloak can't be reached. */
export type PostForm = (url: URL, form: URLSearchParams, address: string | undefined) => Promise<{ status: number; body: unknown }>;

/**
 * Keycloak's refresh grant as a confidential client (R1.2), with the secret in the body as R1 ran it. Keycloak
 * answers 400 invalid_grant for an expired, revoked or ended session; any other answer, a timeout or a network
 * failure keeps the session, so a short Keycloak outage doesn't sign everyone out (T2-04 plan, Assessment 3).
 */
export function keycloakRefreshGrant(options: {
  tokenUrl: URL;
  clientId: string;
  clientSecret: string;
  post: PostForm;
}): RefreshGrant {
  return async (refreshToken, address) => {
    let answer: { status: number; body: unknown };
    try {
      answer = await options.post(
        options.tokenUrl,
        new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: refreshToken,
          client_id: options.clientId,
          client_secret: options.clientSecret,
        }),
        address,
      );
    } catch {
      return "unavailable";
    }
    const body = answer.body as Record<string, unknown> | undefined;
    if (answer.status === 400 && body?.error === "invalid_grant") return "lapsed";
    if (
      answer.status !== 200 ||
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
 * The access token for a session, refreshed on demand: when less than MARGIN_MS is left, or when Kong refused the
 * token the caller sent (`refused`) and the session still holds it; a newer one is returned as is. One refresh at a time per session: concurrent callers share it, so a refresh token is never
 * sent twice at once, which keeps working if the realm turns on rotation. The newest refresh token is always kept.
 */
export function tokenSource<T extends Tokens>(options: {
  sessions: SessionStore<T>;
  refresh: RefreshGrant;
  logger: Pick<ChassisLogger, "info" | "warn">;
  clock?: () => number;
}): (sessionId: string, address: string | undefined, opts?: { refused?: string }) => Promise<TokenResult> {
  const { sessions, refresh, logger } = options;
  const clock = options.clock ?? Date.now;
  const inFlight = new Map<string, Promise<TokenResult>>();

  async function renew(id: string, data: T, address: string | undefined): Promise<TokenResult> {
    const result = await refresh(data.refreshToken, address);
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

  return async (id, address, opts) => {
    const pending = inFlight.get(id);
    if (pending !== undefined) return pending;
    const session = sessions.get(id);
    if (session === undefined) return "lapsed";
    const refused = opts?.refused !== undefined && opts.refused === session.data.accessToken;
    if (!refused && session.data.expiresAt - clock() > MARGIN_MS) return session.data.accessToken;
    const promise = renew(id, session.data, address).finally(() => inFlight.delete(id));
    inFlight.set(id, promise);
    return promise;
  };
}

/**
 * The helper's TokenFor: the request's session, refreshed through Kong's token endpoint. On "lapsed" the cookie is
 * already cleared, so the caller only answers 401 unauthenticated. A call with a live session counts as activity.
 */
export function tokenForRequest(context: Omit<RouteContext, "tokenFor">): TokenFor {
  const source = tokenSource({
    sessions: context.sessions,
    logger: context.logger,
    refresh: keycloakRefreshGrant({
      tokenUrl: new URL(`${context.settings.kongUrl}/realms/setpiece/protocol/openid-connect/token`),
      clientId: context.settings.clientId,
      clientSecret: context.secret("keycloak_alpha_web_secret"),
      post: postForm,
    }),
  });
  return async (request, reply, opts) => {
    const id = readCookie(request, SESSION_COOKIE);
    const result = id === undefined || id === "" ? "lapsed" : await source(id, request.ip, opts);
    if (result === "lapsed") clearSessionCookie(reply);
    else if (id !== undefined) context.sessions.touch(id);
    return result;
  };
}
