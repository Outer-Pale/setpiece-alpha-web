import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";
import type { FastifyInstance, FastifyReply } from "fastify";
import { contactLine } from "../contact.ts";
import type { RouteContext } from "../routes.ts";
import type { Profile } from "../sessions.ts";
import { idHash } from "../sessions.ts";
import { readCookie, SESSION_COOKIE, setSessionCookie, setSignInCookie, signInStates } from "./cookie.ts";
import { type PendingSignIn, type PendingSignIns, SIGN_IN_TTL_MS } from "./login.ts";

/** How long the helper waits for Keycloak's token endpoint. */
const TOKEN_TIMEOUT_MS = 10_000;

/** Sign-in can't go on: the person starts again (400). */
class Refused extends Error {}
/** Keycloak can't be reached or failed: the person tries again shortly (503). */
class Unavailable extends Error {}

interface TokenResponse {
  access_token: string;
  refresh_token: string;
  id_token: string;
  expires_in: number;
}

/** POSTs a form for the browser at `address` and parses the JSON answer. On https, Kong's certificate is trusted through NODE_EXTRA_CA_CERTS (R1.4). */
export function postForm(url: URL, form: URLSearchParams, address: string | undefined): Promise<{ status: number; body: unknown }> {
  return new Promise((resolve, reject) => {
    const body = form.toString();
    const send = url.protocol === "https:" ? httpsRequest : httpRequest;
    const req = send(
      url,
      {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          accept: "application/json",
          "content-length": Buffer.byteLength(body),
          // Kong's speed limit counts this call against the browser's address, not the helper's. A connection already
          // reset has no address, and its call still goes out.
          ...(address === undefined ? {} : { "x-forwarded-for": address }),
        },
        timeout: TOKEN_TIMEOUT_MS,
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (text += chunk));
        res.on("end", () => {
          let json: unknown;
          try {
            json = JSON.parse(text);
          } catch {
            json = undefined;
          }
          resolve({ status: res.statusCode ?? 0, body: json });
        });
        res.on("error", () => reject(new Unavailable("token response broken")));
      },
    );
    req.on("timeout", () => req.destroy(new Error("timeout")));
    req.on("error", () => reject(new Unavailable("token endpoint unreachable")));
    req.end(body);
  });
}

const isTokenResponse = (b: unknown): b is TokenResponse => {
  const t = b as Partial<TokenResponse> | undefined;
  return (
    typeof t?.access_token === "string" &&
    typeof t.refresh_token === "string" &&
    typeof t.id_token === "string" &&
    typeof t.expires_in === "number"
  );
};

/**
 * The ID token's claims, once its issuer, audience, authorized party, nonce and expiry check out. The signature
 * is not checked: the token came straight from the token endpoint over TLS (OIDC Core 3.1.3.7 item 6; R1.1).
 */
function checkIdToken(idToken: string, expected: { issuer: string; clientId: string; nonce: string; now: number }) {
  const [, payload, , extra] = idToken.split(".");
  if (payload === undefined || extra !== undefined) throw new Refused("id token shape");
  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  } catch {
    throw new Refused("id token shape");
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) throw new Refused("id token shape");
  const claims = parsed as Record<string, unknown>;
  const aud = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (claims.iss !== expected.issuer) throw new Refused("issuer");
  if (!aud.includes(expected.clientId)) throw new Refused("audience");
  if ((aud.length > 1 || claims.azp !== undefined) && claims.azp !== expected.clientId) throw new Refused("azp");
  if (claims.nonce !== expected.nonce) throw new Refused("nonce");
  if (typeof claims.exp !== "number" || claims.exp * 1000 <= expected.now) throw new Refused("expired");
  if (typeof claims.sub !== "string" || claims.sub === "") throw new Refused("subject");
  return claims as Record<string, unknown> & { sub: string };
}

/** The organisation claim is keyed by alias (`{"dev": {...}}`, or a list of aliases without attributes). */
function organisationOf(claim: unknown, names: ReadonlyMap<string, string>): string | null {
  const alias = Array.isArray(claim) ? claim[0] : claim !== null && typeof claim === "object" ? Object.keys(claim)[0] : undefined;
  return typeof alias === "string" ? (names.get(alias) ?? alias) : null;
}

const stringOrNull = (v: unknown) => (typeof v === "string" ? v : null);

/** The helper's own small pages, with no script (review X-6). Words from design/message-catalogue.md. */
const PAGES = {
  "sign-in-failed": { status: 400, title: "Sign-in didn't work", body: "Start again from the sign-in page." },
  unavailable: {
    status: 503,
    title: "Temporarily unavailable",
    body: "Part of Setpiece isn't answering right now. Try again in a few seconds.",
  },
} as const;

function page(reply: FastifyReply, key: keyof typeof PAGES, contact: string): FastifyReply {
  const { status, title, body } = PAGES[key];
  return reply
    .code(status)
    .header("cache-control", "no-store")
    .type("text/html; charset=utf-8")
    .send(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title></head>` +
        `<body><h1>${title}</h1><p>${body}</p>${contactLine(contact)}<p><a href="/auth/login">Sign in again</a></p></body></html>`,
    );
}

/** Where the browser goes after a sign-in: its page, told how Keycloak's own page ended when the app had asked for one. */
function backTo({ returnTo, action }: PendingSignIn, status: unknown, origin: string): string {
  if (action === undefined || status === undefined) return returnTo;
  const url = new URL(returnTo, origin);
  url.searchParams.set("kc_action_status", status === "success" || status === "cancelled" ? status : "error");
  return url.pathname + url.search + url.hash;
}

/**
 * GET /auth/callback: checks the state against the browser's sign-in cookie, exchanges the code with the client
 * secret and PKCE verifier at Kong's token endpoint, checks the ID token, keeps the tokens in a new session and
 * sends the browser back to its page with only the session cookie.
 */
export function callbackRoute(
  app: FastifyInstance,
  context: RouteContext,
  pending: PendingSignIns,
  organisationNames: ReadonlyMap<string, string>,
): void {
  const { publicUrl, kongUrl, origin, clientId, supportContact } = context.settings;
  const tokenUrl = new URL(`${kongUrl}/realms/setpiece/protocol/openid-connect/token`);
  const clientSecret = context.secret("keycloak_alpha_web_secret");
  const issuer = `${publicUrl}/realms/setpiece`;

  async function exchange(code: string, signIn: PendingSignIn, address: string | undefined): Promise<{ tokens: TokenResponse; profile: Profile }> {
    const form = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: `${origin}/auth/callback`,
      client_id: clientId,
      client_secret: clientSecret,
      code_verifier: signIn.verifier,
    });
    const { status, body } = await postForm(tokenUrl, form, address);
    // A 429 is Kong's rate limit, which passes in a moment (OP-461).
    if (status >= 500 || status === 0 || status === 429) throw new Unavailable(`token endpoint ${status}`);
    // Keycloak refusing the helper's own client is a deployment fault, so signing in again can't help (RFC 6749 §5.2).
    // Only these fixed codes reach the log, never the response body.
    const error = (body as { error?: unknown } | undefined)?.error;
    if (error === "invalid_client" || error === "unauthorized_client") throw new Unavailable(`token endpoint ${status} ${error}`);
    if (status !== 200 || !isTokenResponse(body)) throw new Refused(`token endpoint ${status}`);
    const claims = checkIdToken(body.id_token, { issuer, clientId, nonce: signIn.nonce, now: Date.now() });
    return {
      tokens: body,
      profile: {
        personId: claims.sub,
        name: stringOrNull(claims.name),
        email: stringOrNull(claims.email),
        organisation: organisationOf(claims.organization, organisationNames),
      },
    };
  }

  app.get("/auth/callback", async (request, reply) => {
    const query = request.query as Record<string, unknown>;
    const browserStates = signInStates(request);
    const given = typeof query.state === "string" ? query.state : undefined;
    // Drop the given state from the cookie and keep the browser's other sign-ins (OP-455).
    setSignInCookie(reply, browserStates.filter((s) => s !== given), SIGN_IN_TTL_MS / 1000);
    try {
      // The state must be one this browser was given, and is used once whatever happens next.
      const signIn = given !== undefined && browserStates.includes(given) ? pending.take(given) : undefined;
      if (signIn === undefined) throw new Refused("state");
      if (typeof query.code !== "string" || query.code === "") throw new Refused("no code");
      const { tokens, profile } = await exchange(query.code, signIn, request.ip);
      const old = readCookie(request, SESSION_COOKIE);
      if (old !== undefined && old !== "") context.sessions.destroy(old);
      const session = context.sessions.create({
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        expiresAt: Date.now() + tokens.expires_in * 1000,
        profile,
      });
      request.log.info({ event: "signin.completed", session: idHash(session.id) }, "signed in");
      setSessionCookie(reply, session.id);
      return reply.header("cache-control", "no-store").redirect(backTo(signIn, query.kc_action_status, origin), 302);
    } catch (error) {
      if (!(error instanceof Refused || error instanceof Unavailable)) throw error;
      request.log.warn({ event: "signin.failed", reason: error.message }, "sign-in failed");
      return page(reply, error instanceof Unavailable ? "unavailable" : "sign-in-failed", supportContact);
    }
  });
}
