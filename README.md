# setpiece-alpha-web

The Setpiece alpha front end: a React and Vite web app (`web/`) and its session helper (`session/`), run against the Setpiece stack from [Outer-Pale/set-piece-project](https://github.com/Outer-Pale/set-piece-project). Built to be replaced.

## Run it

One command brings up the Setpiece stack, the session helper and the app from clean checkouts (OP-432, A11). Tested on Linux; on Windows use WSL2 with Docker Desktop's WSL integration, and run everything inside the WSL2 shell.

### What you need

- Docker with Compose v2.24.0 or later (the version in set-piece-project's `platform/compose.version`; `docker compose version`), and about 4 GiB of free memory for the containers (the host run used 3.6 GiB).
- bash, git, openssl and Node 26 on the host: the platform's `scripts/secrets-init` and `scripts/build-local` run small Node scripts. Ports 4000 and 8443 free on localhost.
- A GitHub token with `read:packages` (a classic personal access token), for the chassis packages and the platform's signed init image. Put it in the token file and log in to GHCR with it:

  ```sh
  install -d -m 700 ~/.config/setpiece
  (umask 077; printf '%s' "$TOKEN" > ~/.config/setpiece/packages-token)
  printf '%s' "$TOKEN" | docker login ghcr.io -u <your GitHub login> --password-stdin
  ```

### Start and stop

```sh
git clone https://github.com/Outer-Pale/setpiece-alpha-web && cd setpiece-alpha-web
git clone https://github.com/Outer-Pale/set-piece-project ../set-piece-project
git -C ../set-piece-project checkout "$(cat contracts/SOURCE)"
scripts/alpha-up ../set-piece-project     # prints http://localhost:4000/ once the helper is healthy
scripts/alpha-down ../set-piece-project   # stops the helper, then the stack
```

The first run builds every image and took 6 minutes in a fresh cloud session (4 CPUs); later runs reuse them. Running `scripts/alpha-up` again changes nothing. It runs the platform's `scripts/up --dev` with Kong on 8443 (`KONG_PUBLISH_PORT` and `PUBLIC_URL` override it), then builds the helper's image with the web app inside and starts it from `compose.alpha.yaml` on `127.0.0.1:4000`. The helper serves the app under a strict content policy: scripts from its own origin only (`session/src/headers.ts`, which must equal `web/csp.ts`).

### Sign in

Open http://localhost:4000/. It sends you to Keycloak at https://localhost:8443, which uses Kong's self-signed certificate, so the browser warns the first time: choose Advanced, then continue to localhost. (To trust it instead, import `../set-piece-project/secrets/kong_tls.crt`.) Keycloak asks for the username first, then the password on a second page.

| Person | Username | Organisation |
|---|---|---|
| Alice Example | `test-dev` | Development |
| Bob Example | `test-dev-2` | Development |

Both share one password, made by the platform's `scripts/secrets-init` on the first run: `cat ../set-piece-project/secrets/keycloak_test_user_password`. Keycloak locks an account after repeated wrong passwords. To use both people at once, open Bob in a private window.

### If it fails

- `no package token`, or a 401 or 403 from `npm.pkg.github.com`: the token file is missing or lacks `read:packages`.
- `denied` or `manifest unknown` pulling `ghcr.io/outer-pale/…`: run the `docker login ghcr.io` above.
- `is at …, not the pinned …`: check out the commit in `contracts/SOURCE`, as the message says.
- A port already in use: stop whatever holds 4000 or 8443, or set `KONG_PUBLISH_PORT`.

### Run the end-to-end tests against it

```sh
corepack enable && pnpm install --frozen-lockfile
pnpm --filter e2e exec playwright install chromium firefox
pnpm --filter e2e test   # needs ../set-piece-project beside this checkout; one worker: Kong rate-limits per client address
```

## Develop

Node 26 and pnpm through corepack:

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm -r check   # tsc and eslint in every package
pnpm -r test    # vitest
```

## Web app

`web/` is the React and Vite app (OP-427). The shell's kit, its licence and the content policy are recorded in `research/R3-shell-and-kit.md`.

```sh
pnpm --filter web dev            # http://localhost:5173; /auth and /api go to HELPER_URL (default http://localhost:4000)
pnpm --filter web build          # web/dist; COMMIT sets the build stamp's commit
pnpm --filter web test           # builds, then vitest (no inline script, the AN-11 lint rule)
pnpm --filter web test:browser   # the shell under the strict CSP in Chromium and Firefox
```

With the helper running, sign in once at `http://localhost:4000`, then use `:5173`: cookies are scoped by host, not port. In a cloud session, set `PLAYWRIGHT_CHROMIUM_PATH=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome` for `test:browser`.
