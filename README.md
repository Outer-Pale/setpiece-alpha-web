# setpiece-alpha-web

The Setpiece alpha front end: a React and Vite web app (`web/`) and its session helper (`session/`), run against the Setpiece stack from [Outer-Pale/set-piece-project](https://github.com/Outer-Pale/set-piece-project). Built to be replaced.

## Run it

One command will bring up the stack, the helper and the app from a clean checkout on Linux or WSL2 (acceptance check A11, documented by OP-447). It isn't written yet.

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
