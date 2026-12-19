// SPIKE R1 (OP-418). Throwaway reference code, not the helper OP-426/OP-430 build.
// A bare Fastify helper: sign-in with code + PKCE as a confidential client, tokens kept in memory,
// an HttpOnly session cookie, refresh inline on /api, RP-initiated logout, /api/* forwarded to Kong.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import { randomBytes, createHash } from 'node:crypto';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import oauth2 from '@fastify/oauth2';
import { Agent, request as undiciRequest } from 'undici';

const env = (k, d) => process.env[k] ?? d ?? (() => { throw new Error(`${k} is required`); })();
const PUBLIC_URL = env('PUBLIC_URL'); // the browser's Keycloak origin, through Kong (also every token's iss origin)
const KONG_URL = env('KONG_URL', 'https://kong:8443'); // Kong from inside Docker, on setpiece_edge
const KONG_SERVERNAME = env('KONG_SERVERNAME', 'localhost'); // Kong's certificate names only localhost and 127.0.0.1
const KONG_CA = readFileSync(env('KONG_CA_FILE', '/run/secrets/kong_tls.crt'));
const HELPER_ORIGIN = env('HELPER_ORIGIN', 'http://localhost:3000');
const CLIENT_ID = env('CLIENT_ID', 'setpiece-alpha-web');
const CLIENT_SECRET = readFileSync(env('CLIENT_SECRET_FILE', '/run/secrets/client_secret'), 'utf8');
const COOKIE = env('COOKIE_NAME', '__Host-Http-setpiece_session');
const OIDC = '/realms/setpiece/protocol/openid-connect';

// One TLS setup for every call to Kong: its CA and the name its certificate carries.
const kongAgent = new Agent({ connect: { ca: KONG_CA, servername: KONG_SERVERNAME } });
const kongHttpsAgent = new https.Agent({ ca: KONG_CA, servername: KONG_SERVERNAME, keepAlive: true });

/** @type {Map<string, {sub:string, tokens:any, expiresAt:number, idToken:string, claims:any}>} */
const sessions = new Map();
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);
const cookieOpts = { httpOnly: true, secure: true, sameSite: 'strict', path: '/' };

const app = Fastify({ logger: { level: 'info', redact: ['req.headers.cookie', 'req.headers.authorization'] } });
await app.register(cookie);
await app.register(oauth2, {
  name: 'kc',
  scope: ['openid'],
  pkce: 'S256',
  hostPrefixedCookies: true, // __Host-oauth2-* for the state and verifier cookies
  credentials: {
    client: { id: CLIENT_ID, secret: CLIENT_SECRET },
    auth: {
      // The browser goes to PUBLIC_URL; the helper's own calls go to Kong by name (R1.4).
      authorizeHost: PUBLIC_URL, authorizePath: `${OIDC}/auth`,
      tokenHost: KONG_URL, tokenPath: `${OIDC}/token`, revokePath: `${OIDC}/revoke`,
    },
    options: { authorizationMethod: 'body' },
    http: { agents: { https: kongHttpsAgent, http: new http.Agent(), httpsAllowUnauthorized: kongHttpsAgent } },
  },
  startRedirectPath: '/auth/login',
  callbackUri: `${HELPER_ORIGIN}/auth/callback`,
});

const claimsOf = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString());
const problem = (reply, status, title, code) => reply.code(status).type('application/problem+json')
  .send({ type: 'about:blank', title, status, code });
const unauthenticated = (reply) => problem(reply, 401, 'Unauthorized', 'unauthenticated');

function sessionOf(request) {
  const id = request.cookies[COOKIE];
  return id ? [id, sessions.get(id)] : [undefined, undefined];
}

app.get('/auth/callback', async (request, reply) => {
  const { token } = await app.kc.getAccessTokenFromAuthorizationCodeFlow(request, reply);
  const id = randomBytes(32).toString('base64url');
  const claims = claimsOf(token.id_token); // from the token endpoint over TLS (OIDC Core 3.1.3.7 item 6)
  sessions.set(id, { tokens: token, idToken: token.id_token, claims, expiresAt: Date.now() + token.expires_in * 1000 });
  request.log.info({ session: hash(id), sub: claims.sub }, 'signed in');
  reply.setCookie(COOKIE, id, cookieOpts).redirect('/');
});

app.get('/auth/me', async (request, reply) => {
  const [, s] = sessionOf(request);
  if (!s) return unauthenticated(reply);
  const { sub, name, preferred_username, email, organization } = s.claims;
  return { sub, name, preferred_username, email, organization };
});

async function freshAccessToken(id, s, log) {
  if (Date.now() < s.expiresAt - 5000) return s.tokens.access_token;
  // One refresh per session at a time: concurrent calls share it, so a rotated refresh token is used once.
  s.refreshing ??= app.kc.getNewAccessTokenUsingRefreshToken(s.tokens, {}).then((res) => {
    s.tokens = res.token;
    s.expiresAt = Date.now() + res.token.expires_in * 1000;
    log.info({ session: hash(id) }, 'refreshed');
  }).finally(() => { s.refreshing = undefined; });
  await s.refreshing;
  return s.tokens.access_token;
}

// CSRF (AN-02, RFC 10017 6.1.3.3.2): every fetch endpoint needs the custom header; non-GET also needs our Origin.
// Navigations (/auth/login, /auth/callback, /) can't carry a header and change nothing the attacker can use.
app.addHook('onRequest', async (request, reply) => {
  const path = request.url.split('?')[0];
  if (!path.startsWith('/api/') && path !== '/auth/me' && path !== '/auth/logout') return;
  const safe = ['GET', 'HEAD'].includes(request.method);
  if (request.headers['x-setpiece-csrf'] !== '1' || (!safe && request.headers.origin !== HELPER_ORIGIN)) {
    return problem(reply, 403, 'Forbidden', 'csrf');
  }
});

app.post('/auth/logout', async (request, reply) => {
  const [id, s] = sessionOf(request);
  reply.clearCookie(COOKIE, cookieOpts);
  if (s) {
    sessions.delete(id);
    // Back-channel logout: Keycloak ends the person's SSO session when the confidential client posts its
    // refresh token to the end_session endpoint. No token goes through the browser, and it doesn't rely on a
    // browser navigation completing.
    const res = await undiciRequest(`${KONG_URL}${OIDC}/logout`, {
      method: 'POST', dispatcher: kongAgent,
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: s.tokens.refresh_token }).toString(),
    });
    await res.body.dump();
    request.log.info({ session: hash(id), keycloak: res.statusCode }, 'signed out');
    if (res.statusCode !== 204) return problem(reply, 502, 'Bad Gateway', 'logout-failed');
  }
  return reply.code(204).send();
});

// The forward: only the allow-listed headers Kong keeps, plus the person's token. No cookie goes upstream.
const FORWARD = ['accept', 'content-type', 'if-match', 'if-none-match', 'idempotency-key', 'traceparent', 'tracestate'];
app.all('/api/*', async (request, reply) => {
  const [id, s] = sessionOf(request);
  if (!s) return unauthenticated(reply);
  let token;
  try { token = await freshAccessToken(id, s, request.log); } catch (e) {
    sessions.delete(id);
    request.log.warn({ session: hash(id), err: e.message }, 'refresh failed');
    reply.clearCookie(COOKIE, cookieOpts);
    return unauthenticated(reply);
  }
  const path = request.url.slice('/api'.length);
  if (!/^\/v1\/[A-Za-z0-9/_-]*(\?.*)?$/.test(path)) return problem(reply, 404, 'Not Found', 'not-found'); // RFC 10017 6.1.3.6
  const headers = { authorization: `Bearer ${token}` };
  for (const h of FORWARD) if (request.headers[h]) headers[h] = request.headers[h];
  const res = await undiciRequest(`${KONG_URL}${path}`, {
    method: request.method, headers, dispatcher: kongAgent,
    body: ['GET', 'HEAD'].includes(request.method) ? undefined : JSON.stringify(request.body),
  });
  reply.code(res.statusCode);
  for (const h of ['content-type', 'etag', 'location', 'retry-after', 'www-authenticate']) {
    if (res.headers[h]) reply.header(h, res.headers[h]);
  }
  return reply.send(Buffer.from(await res.body.arrayBuffer()));
});

app.get('/', async (request, reply) => reply.type('text/html').send(
  '<!doctype html><title>R1 spike</title><h1>R1 spike</h1><p id="who"></p>'));

app.get('/livez', async () => ({ ok: true }));

await app.listen({ host: '0.0.0.0', port: 3000 });
