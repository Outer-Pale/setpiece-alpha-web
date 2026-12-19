# setpiece-alpha-web

The Setpiece alpha front end: a React and Vite web app and its session helper (Fastify), run against the Setpiece stack from Outer-Pale/set-piece-project. Built to be replaced. Linear project P-OP-23 "Alpha front end · Sprint 1".

# Commands

- Node 26 and pnpm through corepack (`corepack enable`; `package.json` pins both). Install: `pnpm install --frozen-lockfile`. Check (tsc and eslint in each package): `pnpm -r check`. Unit tests (vitest): `pnpm -r test`. The `ci` workflow runs these three and must pass before a merge.
- Workspace packages are `session/`, `web/` and `e2e/` (`pnpm-workspace.yaml`). A folder outside that list, such as a spike, is not checked by `ci`.
- Shared config is at the root: `tsconfig.base.json`, `eslint.config.js`, and the version catalog in `pnpm-workspace.yaml` (chassis packages pinned at set-piece-project's version). Depend on `catalog:` versions, not your own.
- The chassis packages come from GitHub Packages. The outer-pale plugin's session-start hook writes the token to `~/.config/setpiece/packages-token` and the user npmrc from the environment variable `GITHUB_PACKAGES`. If `pnpm view @outer-pale/chassis-core version` gives 401, the hook didn't run.
- Stack runs need set-piece-project checked out beside this repo at the commit in `contracts/SOURCE` (the pinned set-piece-project commit), with `SETPIECE_DIR` pointing at it, and Docker started with that checkout's `scripts/cloud-dockerd` in a cloud session.

# Where work happens

- Trunk-based (Harry, 19 Dec 2026): `main` is the only long-lived branch. Each Linear issue gets its own branch from `main` and one PR; when the PR squash-merges, delete the branch, and the issue closes because the title names it.
- One Linear issue per PR. Title: `<type>(alpha): <what> (OP-NNN)`, the same form in set-piece-project for the T1 issues.
- Name the sub-issue in a PR title, never a milestone or a parent: a merged PR that names an issue closes it.
- Claude squash-merges its own PR once CI is green and an agent review is clean.
- `main` requires the `agent-review` check (Harry, 19 Dec 2026, OP-454). After an independent agent review of the PR's head commit is clean:
  1. Post a PR comment through the API (not the web UI) containing the line `agent-review: clean <full head SHA>`. Only comments by people with write access count, and only for that exact SHA, so every push needs a new review and comment.
  2. Once the failed `agent-review` run for that SHA has finished, re-run it: the run id is in the check's `details_url` (`gh api repos/Outer-Pale/setpiece-alpha-web/commits/<sha>/check-runs`), then `gh api -X POST repos/Outer-Pale/setpiece-alpha-web/actions/runs/<run_id>/rerun-failed-jobs`.
  3. Post the review's result on the Linear issue.
  A PR that changes anything under `.github/workflows/` can change the gate itself, so the review checks those changes first.
- What to build comes from, in this order: Harry's words; the spec (https://claude.ai/artifact/CZMCrnPkkzx89gpjKYcTGw); the 18 Dec project review's rulings X-1 to X-13 and its interface contract; the issue's plan; the Linear issue. The archive copies are in OneDrive `Claude/archive/set-piece-project-v1.0/alpha-frontend/`.
- Charter, register and retro log for the project are in the project memory. Add a dated entry to `retro.md` whenever the process, setup or workflow helps or gets in the way.

# Conventions

- No token ever reaches the browser: no access or refresh token in storage, page script or a readable cookie (A9, AN-01).
- Every visible string comes from the design documents in `design/` (flows and message catalogue). Copy them; don't reword them in components or tests.
- The CSRF header is the constant `x-setpiece-csrf: 1`. The helper listens on 8080 in the container, published as `127.0.0.1:4000:8080`.
- Scratch and review reports go in `.work/`, which is never committed.

# Gotchas

- Kong routes no Keycloak discovery, and its certificate names only localhost: configure the OIDC endpoints explicitly.
- Kong rate-limits per client address, and every browser shares the helper's address, so e2e runs with one worker.
- The `services` workflow on set-piece-project `main` is red from an attestation login issue that predates the sprint. T1 PRs merge on a green PR run.
