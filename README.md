# setpiece-alpha-web

The Setpiece alpha front end: a React and Vite web app (`web/`) and its session helper (`session/`), run against the Setpiece stack from [Outer-Pale/set-piece-project](https://github.com/Outer-Pale/set-piece-project). Built to be replaced.

## Run it

One command brings up the Setpiece stack, the session helper and the app (OP-432; the full A11 walkthrough is OP-447). It needs Docker with Compose, git, a checkout of [Outer-Pale/set-piece-project](https://github.com/Outer-Pale/set-piece-project) at the commit in `contracts/SOURCE`, the package token in `~/.config/setpiece/packages-token`, and a `docker login ghcr.io` for the platform's signed init image.

```sh
git clone https://github.com/Outer-Pale/set-piece-project ../set-piece-project
git -C ../set-piece-project checkout "$(cat contracts/SOURCE)"
scripts/alpha-up ../set-piece-project     # prints http://localhost:4000/ once the helper is healthy
scripts/alpha-down ../set-piece-project   # stops the helper, then the stack
```

`scripts/alpha-up` runs the platform's `scripts/up --dev` with Kong on 8443 (`KONG_PUBLISH_PORT` and `PUBLIC_URL` override it), then builds the helper's image with the web app inside and starts it from `compose.alpha.yaml` on `127.0.0.1:4000`. Running it again changes nothing. The helper serves the app under a strict content policy: scripts from its own origin only (`session/src/headers.ts`, which must equal `web/csp.ts`).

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
