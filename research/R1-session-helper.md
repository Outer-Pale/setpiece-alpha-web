# R1: the session helper (sign-in, refresh, sign-out, the API forward)

Spike for Linear OP-418 (T2-01), run 19 Dec 2026 in a cloud session against set-piece-project `main` `cefd8de` brought up with `scripts/up --dev` (Kong published on 8443, `PUBLIC_URL=https://localhost:8443`). The spike code, the Playwright check and every log quoted here are in [`r1-spike/`](r1-spike/). It is throwaway reference code, outside the pnpm workspace, so `ci` does not check it.

## Result

**Go. The session helper works as D1 describes; no fallback is needed, and the browser never holds a token.** A bare Fastify 5 helper running beside Kong signs test-dev in through Keycloak as a confidential client with code and PKCE. It gets 200 from `/api/v1/examples` through Kong with the person's token, refreshes after the 60 s access token expires, and signs out of both its own session and Keycloak's. The acceptance script passed 3 of 3 runs in a row. Earlier attempts that day failed while the script was being written (Keycloak's two-step login, then the review fixes below); the three runs quoted are of the final code.

| Question | Call | In one line |
|---|---|---|
| R1.1 Library | **Go: `@fastify/oauth2` 8.3.3** | Code + PKCE S256 and refresh work. Logout is about 15 lines of our own, because the plugin has no logout. `openid-client` is not needed. |
| R1.2 Client | **Go: a new confidential client `setpiece-alpha-web`** | `setpiece-edge-claims` keeps `setpiece-edge` in `aud`, and edge-auth accepts its first and refreshed tokens. OP-415 should copy `r1-spike/realm-client.diff`, with three changes. |
| R1.3 Logout | **Go: back-channel** | The helper posts the refresh token to Keycloak's logout endpoint with its client credentials (204), which ends the Keycloak session. No token goes through the browser, and nothing depends on a browser navigation. The next sign-in asks for the password. |
| R1.4 Placement | **Go: beside Kong, not behind it** | The helper runs in its own Compose project on external network `setpiece_edge`. It reaches the token endpoint, JWKS and API all through `https://kong:8443`. It needs no `idp` network. |
| R1.5 RFC 10017 | **Go, with two changes to AN-01 and AN-02** | Use SameSite=Strict and the `__Host-Http-` cookie name. Require the custom header on every fetch to the helper (`/api/*`, `/auth/me`, `/auth/logout`), not only on state-changing ones. |

**Two other changes for later issues:**

- **The helper can't pass the chassis conformance suite.** The suite needs chassis-http, which the helper can't use. The M1 check ("the helper passes the chassis conformance suite") and AN-07's check need replacing with the helper's own health and drain tests. chassis-core's own pieces do run under plain Fastify (below).
- **The callback URL is logged with its `code`.** Fastify's default request log writes `/auth/callback?state=…&code=…`. The real helper must leave the query string out of that line (AN-03).

## Acceptance checks

`node r1-check.mjs` was run three times in a row, at 22:07, 22:08 and 22:09 UTC. Each run printed `R1 CHECK PASS` ([`results/r1-check-3-runs.log`](r1-spike/results/r1-check-3-runs.log)). Here is one run:

```
[0.5s] signed in, back at the helper
[0.5s] /auth/me 200: {"sub":"8baad7d9-…","name":"Test test-dev","preferred_username":"test-dev","email":"test-dev@example.test","organization":{"dev":{"tenant_id":["6f0f3c52-…"]}}}
[0.6s] /api/v1/examples 200 (first token)
[0.6s] POST without the custom header: 403
[0.6s] GET /api without the custom header: 403
[0.6s] A9 holds; helper cookies: __Host-Http-setpiece_session (HttpOnly, Secure, SameSite=Strict)
[0.6s] waiting 65s past the access token's lifetime
[65.8s] 3 concurrent /api/v1/examples 200 after expiry; the helper refreshed once
[65.8s] signed out (204)
[65.8s] /auth/me 401, and 401 with the old cookie replayed; A9 still holds
[66.1s] Keycloak asks for the password again
R1 CHECK PASS
```

| Issue check | How the script checks it | Result |
|---|---|---|
| Sign in, 200, wait past expiry, 200, sign out, 401 from `/auth/me` | It signs in as test-dev. It waits 65 s against the client's 60 s access token, sends three calls at once, and confirms all three get 200 and the helper logged exactly one `refreshed`. After sign-out it also replays the old session cookie from a fresh client and gets 401, so the server dropped the session (not just the browser's cookie). | Pass ×3 |
| No token in `localStorage`, `sessionStorage`, `document.cookie` or page script (A9) | Before and after sign-out, it looks for a JWT-shaped string or the words `access_token`, `refresh_token` and `id_token` in each of those places, the page HTML and every response body the helper sent the browser. `document.cookie` must be empty. Every helper cookie must be HttpOnly and Secure and hold no JWT. The helper's log must hold no JWT either. The spike's page is a static stub, so this proves the helper's side; the real app's A9 test (OP-442) has to scan its own pages. | Pass ×3 |
| After sign-out, Keycloak asks for the password again | Opening `/auth/login` lands on Keycloak's form. After the username, the password field appears; a live session would have sent the browser straight back. | Pass ×3 |
| The note, with a go or change line for R1.1 to R1.5 and the browser contract | This file | Done |

Kong's access log for run 3 ([`results/kong-access.log`](r1-spike/results/kong-access.log)) shows one refresh (`POST …/token 200`) serving the three concurrent `GET /v1/examples 200`, then the back-channel `POST …/logout 204`, all from the helper's address `172.22.0.3`.

## Findings by question

### R1.1 `@fastify/oauth2`, or `openid-client`

`@fastify/oauth2` 8.3.3 does the whole sign-in: `startRedirectPath`, `pkce: 'S256'`, `getAccessTokenFromAuthorizationCodeFlow` and `getNewAccessTokenUsingRefreshToken`. With `hostPrefixedCookies: true` it keeps the state and the code verifier in two `__Host-oauth2-*` cookies, which are HttpOnly and SameSite=Lax. After the callback the browser held only the session cookie, so those two had been removed.

What it doesn't do:

- **Discovery is unusable here.** Kong doesn't route `/.well-known/openid-configuration` (it answers 404; see R1.4). The endpoints are set explicitly with `credentials.auth`, which puts `authorizeHost` (the browser's `PUBLIC_URL`) and `tokenHost` (Kong by name) on different hosts.
- **There is no logout support.** The helper calls Keycloak's logout endpoint itself (`server.mjs`, `POST /auth/logout`).
- **Refresh isn't single-flight.** Concurrent calls after expiry would each refresh, and with refresh-token rotation that can drop a live session. The helper keeps one refresh promise per session; the check proves three concurrent calls cause one refresh.
- **It doesn't validate the ID token.** The helper reads its claims without checking the signature. OIDC Core 3.1.3.7 item 6 allows this for an ID token received straight from the token endpoint over TLS, and that is the only way it arrives. JWKS is reachable through Kong if the real helper wants to check signatures anyway.
- **TLS to Kong** goes through `credentials.http.agents.https`, an `https.Agent` with Kong's CA and `servername: 'localhost'`.

`openid-client` would bring discovery, which can't be used here, and ID-token validation, which isn't needed. **Build on `@fastify/oauth2`.**

### R1.2 The client

A new client, not `setpiece-edge`. RFC 10017 6.1.3.1 says the BFF **MUST** be a confidential client, while `setpiece-edge` is public. The spike's change, for OP-415 to copy, is [`r1-spike/realm-client.diff`](r1-spike/realm-client.diff): a copy of the edge client with `publicClient: false`, its own `client-id-claim`, ID-token mappers for `name`, `preferred_username` and `email`, a 60 s access token and `post.logout.redirect.uris`. Kong and edge-auth accepted its first and refreshed tokens on every run, so `setpiece-edge-claims` puts `setpiece-edge` in `aud` as intended.

For OP-415, three changes from the spike's literal values:

1. **The secret comes from a file.** Add a client secret to `scripts/secrets-init`, write it into the realm as `$(file:UTF-8:/run/secrets/…)` the way the test password is, and mount the same file into the helper. The spike wrote a literal throwaway secret.
2. **The helper's origin is `http://localhost:4000`** (this repo's `CLAUDE.md`: published as `127.0.0.1:4000:8080`), not the spike's `:3000`. Port 3000 is also Grafana's default `GRAFANA_PORT`, so the two would collide on a default stack. Take the origin from an environment substitution as OP-415 plans.
3. **Keep the mappers off the access token** (`access.token.claim: false`), as the spike does. The access token Kong sees is then unchanged from `setpiece-edge`'s.

**What the ID token carries.** Without these mappers it carries nothing for name or email: the realm defines only the scopes `basic`, `organization` and `setpiece-edge-claims` (`platform/generate/realm.ts`). With them it carries `name` ("Test test-dev", which is firstName plus lastName), `preferred_username` and `email`. The organisation claim is keyed by alias (`{"dev":{"tenant_id":[…]}}`) and holds no display name, so AF-04's organisation name still needs OP-415's decision (an organisation attribute, or an alias-to-name map in the helper).

### R1.3 Logout

`POST /auth/logout` deletes the helper's session, clears the cookie, and posts `client_id`, `client_secret` and the session's `refresh_token` to `https://kong:8443/realms/setpiece/protocol/openid-connect/logout`. Keycloak answers 204 and ends the person's SSO session. The helper answers the browser 204, and the app goes to `/`. The next sign-in asks for the password again, so the Keycloak session really ended.

The spike first tried RP-initiated logout through the browser (`end_session` with `id_token_hint` and `post_logout_redirect_uri`), which also passed. The agent review rejected it: the ID token travelled through page script, the address bar and history, and the Keycloak session survived if the browser never completed that navigation. The back channel avoids both. One cost: Keycloak's own SSO cookie in the browser is left pointing at a dead session, which is harmless because Keycloak checks the session on the next sign-in. Keep `post.logout.redirect.uris` on the client anyway, in case a later design wants the front-channel route.

### R1.4 Where the helper sits and how it reaches things

The helper sits **beside Kong**. It runs in its own Compose project (`r1-spike/compose.yaml`) on the external network `setpiece_edge`, published on its own port, and needs no other network.

| Call | URL from the helper | Through | Result |
|---|---|---|---|
| Token (code, refresh) | `https://kong:8443/realms/setpiece/protocol/openid-connect/token` | Kong's `keycloak` route | works |
| JWKS | `https://kong:8443/realms/setpiece/protocol/openid-connect/certs` | same route | 200 (`results/helper-reach.log`) |
| Discovery | `https://kong:8443/realms/setpiece/.well-known/openid-configuration` | not routed | 404, Kong's no-route Problem |
| API | `https://kong:8443/v1/…` | the service routes, edge-auth | 200 |
| Authorize, logout (the browser) | `https://localhost:8443/realms/setpiece/protocol/openid-connect/{auth,logout}` | Kong, published port | works |

**TLS.** Kong's certificate names only `localhost` and `127.0.0.1`. Without `servername: 'localhost'` the helper's call fails with `ERR_TLS_CERT_ALTNAME_INVALID`. With it, and Kong's certificate as the CA (`secrets/kong_tls.crt`, mounted as a secret), every call works. OP-422's SAN change makes `servername` unnecessary.

**Kong's request headers.** The forward sends only `authorization` plus the headers Kong keeps (`accept`, `content-type`, `if-match`, `if-none-match`, `idempotency-key`, `traceparent`, `tracestate`), and no cookie. On the way back it passes `content-type`, `etag`, `location`, `retry-after` and `www-authenticate`.

**Rate limit.** Kong limits each route to 600 requests a minute per client address, and every browser arrives from the helper's address. RFC 10017 6.1.3.5 warns about exactly this. It is harmless for one or two test people, and is why the e2e suite runs with one worker (`CLAUDE.md`).

**Keycloak's login is identity-first.** With organisations on, Keycloak asks for the username, then the password on a second page. The Playwright sign-in helper in OP-442 has to click twice.

### R1.5 What RFC 10017 requires, against AN-01 to AN-03

RFC 10017 (BCP 212, August 2026), section 6.1 "Backend for Frontend":

| RFC 10017 | Requirement | AN item | Spike | Change |
|---|---|---|---|---|
| 6.1.3.1 | BFF **MUST** be a confidential client using the code grant | (D1) | confidential, code + PKCE | OP-415: a secret file |
| 6.1.3.2 | Cookie **MUST** be Secure and HttpOnly | AN-01 | both | none |
| 6.1.3.2 | **SHOULD** be SameSite=Strict | AN-01 says Lax | Strict | **AN-01 to Strict** (see note) |
| 6.1.3.2 | **SHOULD** be Path=/ with no Domain, and named with the `__Host-Http-` prefix | (none) | `__Host-Http-setpiece_session`, Path=/, no Domain | add to AN-01 |
| 6.1.2.3 | Server-side sessions are recommended only at small scale; client-side cookies **SHOULD** be encrypted | AN-03 (in memory) | in-memory map | none: one process, alpha scale |
| 6.1.3.3 | **MUST** defend against CSRF. With the custom-header method, **every** request must carry the header | AN-02: Origin + header on state-changing calls | `x-setpiece-csrf: 1` on every fetch endpoint, plus Origin on non-GET | **AN-02: require the header on every fetch to the helper** |
| 6.1.3.6 | **MUST** forward only to allow-listed hosts and paths | (none) | Kong only, paths `^/v1/[A-Za-z0-9/_-]*` | add to the contract (below) |
| 6.1.2.2 | Session lifetime equal to the refresh token's; invalidate the session when a refresh fails | AF-02 | a failed refresh drops the session and answers 401 | none |

**Why Strict over Lax.** Every call the app makes to the helper is a same-origin `fetch`, so Strict costs nothing there. The one difference shows after the Keycloak callback when the IdP is on another site: the redirect to `/` arrives without the cookie, but the app's first `GET /auth/me` is same-origin and carries it. Here Keycloak (`localhost:8443`) and the helper (`localhost:4000`) are the same site, since ports don't count. Changing AN-01 is a spec edit; Harry decides that, or it goes ahead as the RFC's SHOULD unless he objects.

### Other questions

- **Can the helper use a chassis package?** chassis-core, yes, but only its lower-level pieces; chassis-http, no (as the issue notes said). `chassis-core-try.mjs` runs plain Fastify with `loadConfigOrExit` (YAML plus a secret file), `createChassisLogger` as Fastify's `loggerInstance` (fixed fields, and the secret's field was dropped from the log line), `createLifecycle`, `/livez` and `/readyz`, and `installDrain`. On SIGTERM it logged `chassis.drain.started` and `chassis.drain.complete`, then exited 0 (`results/chassis-core-try.log`). `defineService` needs `http.routes` and builds service declarations, so the helper doesn't use it. Telemetry (`--import @outer-pale/chassis-core/register`) wasn't tried.
- **Secure cookies on `http://localhost`.**
  - **Chromium 158 (tested):** it keeps a Secure cookie from `http://localhost`, both the helper's `__Host-Http-` session cookie and one set by script. It refuses a script-set `__Host-Http-` cookie, so the prefix is enforced (`results/cookie-prefix-check.log`).
  - **Firefox (not tested; no Firefox binary in the session):** it has accepted Secure cookies from localhost since Firefox 75 ([bug 1618113](https://bugzilla.mozilla.org/show_bug.cgi?id=1618113)). Support for the `__Host-Http-` prefix name is unconfirmed ([bug 1982555](https://bugzilla.mozilla.org/show_bug.cgi?id=1982555) landed, then a revert is recorded). A browser that doesn't know the prefix still stores the cookie with the attributes we set, so it doesn't break sign-in.
  - **Safari:** rejects Secure cookies on localhost, but A11 is on Linux or WSL2.

## The browser contract

What OP-426, OP-430 and the web app build against. Every error is `application/problem+json` with `type`, `title`, `status` and `code`.

| Route | Request | Response |
|---|---|---|
| `GET /auth/login?returnTo=<path>` | navigation | 302 to Keycloak; sets `__Host-oauth2-redirect-state` and `__Host-oauth2-code-verifier` (HttpOnly, Secure, SameSite=Lax, Path=/). `returnTo` must be a same-origin path starting with a single `/`, otherwise it is ignored (AF-01). The spike didn't build `returnTo`. |
| `GET /auth/callback` | navigation from Keycloak | 302 to `returnTo` or `/`; sets the session cookie, removes the two flow cookies. On failure, 302 to `/?signin=failed` (spike: a 500). |
| `GET /auth/me` | `fetch`, `x-setpiece-csrf: 1` | 200 `{ sub, name, preferred_username, email, organization }` from the ID token, or 401 `unauthenticated`, or 403 `csrf`. Final shape of `organization` comes from OP-415's decision on the name. |
| `POST /auth/logout` | `fetch`, `Origin` + `x-setpiece-csrf: 1` | 204; the helper has ended its session and Keycloak's on the back channel; the app goes to `/`. Cookie cleared. 502 `logout-failed` if Keycloak refuses; 403 `csrf`. |
| `ANY /api/v1/*` | `fetch`, `x-setpiece-csrf: 1` on every call; `Origin` checked on non-GET; refresh is single-flight per session | Kong's status and body as they are, with `content-type`, `etag`, `location`, `retry-after` and `www-authenticate`. 401 `unauthenticated` when there's no session or refresh fails (the cookie is cleared). 403 `csrf`. 404 for a path outside `^/v1/[A-Za-z0-9/_-]*`. |

**Left for the real helper (from the agent review's second pass, not built in the spike):**

- **Logout errors.** Wrap the Keycloak logout call so a network error also answers 502 `logout-failed` as problem+json (the spike would answer a plain 500). On 502 the helper session is already gone while Keycloak's may live on, so the app should tell the person sign-out may be incomplete and offer to sign in and out again.
- **The Origin check on non-GET calls wasn't exercised:** the forged POST in the check fails on the header first. OP-430's unit tests should send the header with a foreign Origin.
- **The check's response-body scan collects bodies asynchronously,** so a late body could be missed. OP-442 should await each response's body before scanning, not copy this pattern.

**Session cookie:** `__Host-Http-setpiece_session`, an opaque 256-bit random id. HttpOnly; Secure; SameSite=Strict; Path=/; no Domain; no Max-Age. Tokens live only in the helper's memory, keyed by that id. Logs carry the first 12 hex characters of the id's SHA-256, never the id or a token.

## Settings the helper needs

| Setting | Spike value | Notes |
|---|---|---|
| `PUBLIC_URL` | `https://localhost:8443` | the browser's Keycloak origin; also every token's `iss` origin |
| `KONG_URL` | `https://kong:8443` | on `setpiece_edge` |
| `KONG_SERVERNAME` | `localhost` | drop after OP-422 |
| Kong CA | `/run/secrets/kong_tls.crt` | set-piece-project `secrets/kong_tls.crt` |
| `HELPER_ORIGIN` | `http://localhost:3000` (use `:4000`) | the redirect URI and the Origin check |
| `CLIENT_ID` | `setpiece-alpha-web` | |
| Client secret | `/run/secrets/client_secret` | from `scripts/secrets-init` (OP-415) |
| OIDC paths | `/realms/setpiece/protocol/openid-connect/{auth,token,logout,certs}` | explicit; there's no discovery through Kong |

## How to run it again

From `research/r1-spike/`, with set-piece-project beside this repo and its stack up (`scripts/up --dev`, Kong on 8443):

1. Apply `realm-client.diff` to set-piece-project, run `node platform/generate/main.ts`, and re-run `scripts/up --dev` so keycloak-init imports the client.
2. `printf 'r1-spike-secret-not-for-use' > .client_secret && npm install && docker compose up -d`
3. `node r1-check.mjs` (about 70 s; uses the pre-installed Playwright).

**Cloud-session gotcha.** `scripts/build-local` fails with `SELF_SIGNED_CERT_IN_CHAIN` at `npm install --global pnpm`, because the image build doesn't trust the session proxy's CA. The spike copied `/root/.ccr/ca-bundle.crt` into the build context as `.ccr-ca.crt` and added `COPY .ccr-ca.crt /tmp/ca.crt` and `ENV NODE_EXTRA_CA_CERTS=/tmp/ca.crt` after `WORKDIR /repo` in each service Dockerfile, locally and never committed. Any thread that runs the stack in a cloud session needs the same.
