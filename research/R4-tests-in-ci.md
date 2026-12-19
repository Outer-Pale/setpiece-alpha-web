# R4: a Playwright run against the stack in Actions

Spike R4 (Linear OP-429), 19 Dec 2026. Question: how long does one browser test against set-piece-project's `scripts/up --dev` stack take in GitHub Actions from this repository, how flaky is it, and can the `edge` workflow's set-up be reused before the `e2e` workflow (OP-438) is built on it?

**Answer: go.** Three runs in a row passed in 5 min 25 s to 6 min 13 s from start to finish of the job, against a 20 minute limit. edge.yml's set-up works unchanged from this repository once Harry granted it package access. No test retried, and none failed for timing reasons.

## What ran

- Workflow: `.github/workflows/e2e-spike.yml`, on `ubuntu-24.04` (a public repository, so a 4-CPU, 16 GB runner and no metered minutes).
- It checks out set-piece-project at `cefd8de65f16eadc2cce8189e1ed5a2910996ee8` into `platform/`, writes this repository's `GITHUB_TOKEN` to `~/.config/setpiece/packages-token`, logs in to GHCR with it, sets `DOCKER_CONFIG` to an empty folder (the runner's Docker Hub login is refused), and runs `scripts/up --dev` with `KONG_PUBLISH_PORT=8443` and `PUBLIC_URL=https://localhost:8443`. `scripts/down` runs at the end whatever happened.
- Playwright 1.66.1 with Chromium and Firefox installs in the background while the stack starts.
- The journey (`spike/r4/tests/sign-in.spec.ts`), in both browsers: open Keycloak's authorization page through Kong for `setpiece-test` with PKCE, sign in as `test-dev`, check the redirect back to `PUBLIC_URL` carries the code and the state, exchange the code at the token route through Kong, then `GET /v1/examples` through Kong and expect 200.

## Timings

All in seconds. "Job" is the runner's start to end, set-up and `scripts/down` included. The three runs are attempts 1 to 3 of one workflow run on the same commit, each re-run straight after the last on a fresh runner.

| Run | `scripts/up --dev` | Playwright install (in parallel) | Wait for install | Test, 2 browsers | `scripts/down` | Job |
|---|---|---|---|---|---|---|
| [1](https://github.com/Outer-Pale/setpiece-alpha-web/actions/runs/50546537333/attempts/1) | 328 | 33 | 0 | 6 | 19 | 373 |
| [2](https://github.com/Outer-Pale/setpiece-alpha-web/actions/runs/50546537333/attempts/2) | 279 | 48 | 0 | 5 | 19 | 325 |
| [3](https://github.com/Outer-Pale/setpiece-alpha-web/actions/runs/50546537333/attempts/3) | 285 | 41 | 0 | 6 | 19 | 335 |

Earlier runs that failed, before the three: [run 50543876453](https://github.com/Outer-Pale/setpiece-alpha-web/actions/runs/50543876453) attempts 1 to 3 (package access, then the two-step sign-in page) and [run 50545841283](https://github.com/Outer-Pale/setpiece-alpha-web/actions/runs/50545841283) (Firefox's callback wait). Their `scripts/up --dev` took 347 and 267 s.

### Where the time goes in `scripts/up --dev` (run 1, 328 s)

| From | To | Seconds | What |
|---|---|---|---|
| 0 | 41 | 41 | `scripts/build-local`: four service images (edge-auth, permissions, sample-sink, sample) |
| 41 | 60 | 19 | Pull and start Postgres and OpenFGA |
| 60 | 110 | 50 | Pull Keycloak and its init images; Keycloak to healthy (30 s) |
| 110 | 131 | 21 | Realm import, fga-init, Collector |
| 131 | 160 | 29 | Pull Kafka, Connect, Kong and LGTM (in parallel) |
| 160 | 178 | 18 | Kafka to healthy, the migrate containers, edge-auth started |
| 178 | 282 | 104 | `kafka-init` (topics and ACLs) before Connect may start |
| 282 | 308 | 26 | Connect to healthy, then the three connectors |
| 308 | 328 | 20 | Services and Kong to healthy |

The single biggest wait is `kafka-init` at about 100 s. Image pulls add up to about 90 s, spread over the run.

## Flakiness

None seen in the three green runs: both browsers passed each time in 4 to 5 s, with `retries: 0`. Three runs is a small sample; OP-438 should keep retries off on `main` so the "three green runs in a row" check in the charter means something.

Two things the real tests must handle, both found here and fixed in the spike:

- **Keycloak signs in over two pages.** The realm has organizations on, so the first page asks only for the username and the password comes on a second page. Fill `#username`, click `#kc-login`, then fill `#password` and click `#kc-login` again.
- **Firefox does not let `page.route` answer a navigation that arrives by redirect.** Chromium did. Until the session helper serves the callback, wait for the callback URL with `waitUntil: 'commit'` and read it; don't wait for `load`, because Firefox shows its own error page for Kong's 404.

## Package and image access with `GITHUB_TOKEN`

**`GITHUB_TOKEN` is enough, but only after a per-package grant.** Before Harry granted access, this repository's token got `403 Forbidden` from `npm.pkg.github.com` for `@outer-pale/chassis-http`. After the npm packages were granted, GHCR answered `manifest unknown` for `ghcr.io/outer-pale/setpiece-init` until that container was granted too; GHCR says "manifest unknown", not "denied", when the token can't see a package. With both grants, the same token installed every chassis package, pulled chassis-base for the builds, and pulled the init image. No secret is needed.

The grant has to be made once per package (GitHub has no bulk grant): the eight `@outer-pale/chassis-*` npm packages, and the `chassis-base` and `setpiece-init` containers. A new chassis package or a new image will need the same grant before CI here can use it.

## Cost

Nothing while this repository is public: standard runners are free for public repositories. For reference, if it went private, a job of about 6 minutes would bill 6 minutes on the Linux 2-core runner (minutes round up per job), about $0.04 a run at $0.006 a minute ([GitHub's runner pricing](https://docs.github.com/en/billing/reference/actions-runner-pricing)). A private repository on GitHub Free also gets a 2-CPU runner, so the stack would start more slowly than measured here.

## Cache ideas (not built)

Ranked by likely saving, for OP-438 to try only if the run grows towards the limit:

1. **Start the stack without the Kafka half when a test doesn't need it.** About 130 s of the start (`kafka-init`, Connect, connectors) is for events. The grant outbox path needs it, so the full `e2e` run should keep it; a fast subset could skip it if set-piece-project offered a smaller profile.
2. **Cache Playwright's browsers** (`~/.cache/ms-playwright`, keyed on the Playwright version). It saves nothing today, because the install finishes long before the stack does.
3. **Cache the service image builds** with BuildKit's GitHub Actions cache. The builds take about 40 s, so the gain is small.
4. **Pre-pull images.** Pulls already run in parallel with other work; about 90 s in all, so little to gain.

## Notes for OP-438

- Keep edge.yml's set-up as it is: the token file, the GHCR login, the anonymous Docker config, port 8443 and `scripts/down` in an `always()` step.
- The spike skips TLS verification in the browser (`ignoreHTTPSErrors`) because Kong's certificate is self-signed by `scripts/secrets-init`. The real harness should trust `platform/secrets/kong_tls.crt` instead (for the API client, `NODE_EXTRA_CA_CERTS`; for the browsers, a certificate store set up on the runner), matching set-piece-project's rule never to use `-k`.
- Run with one worker, as the repository's CLAUDE.md says (Kong rate-limits per client address). The spike ran its two browser projects in parallel, which was fine for two requests each but won't be for real journeys.
- Don't upload traces from a lasting workflow as they are here: a trace records the typed password and the access token. The spike's stack is created and destroyed within the run, so its traces hold nothing that outlives it.
- Pin set-piece-project by commit, as here, and take it from `contracts/SOURCE` so the stack and the generated client stay on the same commit.
- `scripts/up --dev` cannot run in a Claude cloud session today: the image builds' `npm install` doesn't trust the session proxy's certificate (`SELF_SIGNED_CERT_IN_CHAIN`). Run the stack in Actions, or fix the builds to take the session's CA, before relying on a cloud session for e2e work.
