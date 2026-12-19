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
