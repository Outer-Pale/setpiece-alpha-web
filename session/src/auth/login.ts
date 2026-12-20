import { createHash, randomBytes } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { RouteContext } from "../routes.ts";
import { setSignInCookie, signInStates } from "./cookie.ts";

/** How long a sign-in may take between /auth/login and /auth/callback. */
export const SIGN_IN_TTL_MS = 10 * 60_000;
/** At most this many sign-ins in flight; the oldest is dropped first, so /auth/login can't grow memory without end. */
const MAX_PENDING = 10_000;

/** What the helper keeps between /auth/login and /auth/callback, keyed by the sign-in's state. */
export interface PendingSignIn {
  verifier: string;
  nonce: string;
  returnTo: string;
  expiresAt: number;
}

/** Sign-ins in flight, in memory. Each state can be taken once. */
export function pendingSignIns(clock: () => number = Date.now) {
  const pending = new Map<string, PendingSignIn>();
  return {
    add(state: string, entry: Omit<PendingSignIn, "expiresAt">): void {
      const now = clock();
      // Insertion order is expiry order, so expired entries are at the front.
      for (const [key, value] of pending) {
        if (value.expiresAt > now && pending.size < MAX_PENDING) break;
        pending.delete(key);
      }
      pending.set(state, { ...entry, expiresAt: now + SIGN_IN_TTL_MS });
    },
    take(state: string): PendingSignIn | undefined {
      const entry = pending.get(state);
      pending.delete(state);
      return entry !== undefined && entry.expiresAt > clock() ? entry : undefined;
    },
  };
}
export type PendingSignIns = ReturnType<typeof pendingSignIns>;

const random = () => randomBytes(32).toString("base64url");

/**
 * Where the callback may send the browser: a path on the helper's own origin, outside /auth and /api (AF-01).
 * Anything else (another origin, `//host`, a backslash, a control character, a repeated parameter) is `/`.
 */
export function safeReturnTo(value: unknown, origin: string): string {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || value.includes("\\")) return "/";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) return "/";
  const url = new URL(value, origin);
  // Dot segments can normalise to a leading `//` (`/.//evil.example`), which a browser reads as another host.
  if (url.origin !== new URL(origin).origin || url.pathname.startsWith("//") || /^\/(?:auth|api)(?:\/|$)/.test(url.pathname)) {
    return "/";
  }
  return url.pathname + url.search + url.hash;
}

/** GET /auth/login?return_to=<path>: starts the code flow with PKCE S256, state and nonce. */
export function loginRoute(app: FastifyInstance, context: RouteContext, pending: PendingSignIns): void {
  const { publicUrl, origin, clientId } = context.settings;
  const authorize = `${publicUrl}/realms/setpiece/protocol/openid-connect/auth`;
  app.get("/auth/login", async (request, reply) => {
    const state = random();
    const verifier = random();
    const nonce = random();
    const returnTo = safeReturnTo((request.query as Record<string, unknown>).return_to, origin);
    pending.add(state, { verifier, nonce, returnTo });
    const query = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: `${origin}/auth/callback`,
      scope: "openid",
      state,
      nonce,
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    // Keep the browser's other sign-ins in flight, so a second tab doesn't break the first (OP-455).
    setSignInCookie(reply, [state, ...signInStates(request)], SIGN_IN_TTL_MS / 1000);
    return reply.header("cache-control", "no-store").redirect(`${authorize}?${query}`, 302);
  });
}
