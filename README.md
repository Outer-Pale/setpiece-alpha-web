# setpiece-alpha-web

The Setpiece alpha front end: a React and Vite web app (`web/`) and its session helper (`session/`), run against the Setpiece stack from [Outer-Pale/set-piece-project](https://github.com/Outer-Pale/set-piece-project). Built to be replaced.

## Run it

One command brings up the Setpiece stack, the session helper and the app from clean checkouts (OP-432, A11). Tested on Linux; on Windows use WSL2 with Docker Desktop's WSL integration, and run everything inside the WSL2 shell.

### What you need

- Docker with Compose v2.24.0 or later (the version in set-piece-project's `platform/compose.version`; `docker compose version`) and the buildx plugin (`docker buildx version`; Docker CE's `docker-buildx-plugin`, or Docker Desktop). Your user must run `docker` without sudo: under sudo `$HOME` changes and the token below isn't found. About 4 GiB of free memory for the containers (the host run used 3.6 GiB).
- bash, git, openssl and Node 26 on the host: the platform's `scripts/secrets-init` and `scripts/build-local` run small Node scripts.
- Ports 4000 (the app), 8443 (Kong and Keycloak), 3000 (Grafana) and 24224 (the containers' log input) free. `KONG_PUBLISH_PORT`, `GRAFANA_PORT` and `FLUENT_PORT` move the last three; 4000 is fixed.
- A GitHub token with `read:packages` (a classic personal access token) from an account that can read Outer-Pale's packages, for the chassis packages and the platform's signed init image. Put it in the token file and log in to GHCR with it:

  ```sh
  read -rs TOKEN   # paste the token, then Enter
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

The first run builds every image and took 6 minutes in a fresh cloud session (4 CPUs); later runs reuse them. Running `scripts/alpha-up` again changes nothing. To show who to ask for help on the sign-in pages and in error messages, run it with `SUPPORT_CONTACT` set, such as `SUPPORT_CONTACT='Sam Lee (sam@example.com)'`. It runs the platform's `scripts/up --dev` with Kong on 8443 (`KONG_PUBLISH_PORT` and `PUBLIC_URL` override it), then builds the helper's image with the web app inside and starts it from `compose.alpha.yaml` on `127.0.0.1:4000`. The helper serves the app under a strict content policy: scripts from its own origin only (`session/src/headers.ts`, which must equal `web/csp.ts`).

### Sign in

Open http://localhost:4000/. It sends you to Keycloak at https://localhost:8443, which uses Kong's self-signed certificate, so the browser warns the first time: choose Advanced, then continue to localhost. (To trust it instead, import `../set-piece-project/secrets/kong_tls.crt`; from a Windows browser under WSL2 it is under `\\wsl$\<distro>\…`.) Keycloak asks for the username first, then the password on a second page.

| Person | Username | Organisation |
|---|---|---|
| Alice Example | `test-dev` | Development |
| Bob Example | `test-dev-2` | Development |

Both share one password, made by the platform's `scripts/secrets-init` on the first run: `cat ../set-piece-project/secrets/keycloak_test_user_password`. Keycloak locks an account after repeated wrong passwords. To use both people at once, open Bob in a private window.

### If it fails

- `no package token`, or a 401 or 403 from `npm.pkg.github.com`: the token file is missing or lacks `read:packages`.
- `unauthorized`, `denied` or a 401 or 403 pulling `ghcr.io/outer-pale/…`: run the `docker login ghcr.io` above.
- `is at …, not the pinned …`: check out the commit in `contracts/SOURCE`, as the message says.
- A port already in use: stop whatever holds it, or move it with the variables above (with Kong moved, the e2e tests also need `KONG_URL`).

### Run the end-to-end tests against it

The install reads the chassis packages from GitHub Packages, so npm needs the same token. Node 26 no longer ships corepack, so install it first:

```sh
echo "//npm.pkg.github.com/:_authToken=$(cat ~/.config/setpiece/packages-token)" >> ~/.npmrc
npm install --global corepack && corepack enable
pnpm install --frozen-lockfile
pnpm --filter e2e exec playwright install --with-deps chromium firefox   # --with-deps installs system libraries (sudo)
pnpm --filter e2e test   # needs ../set-piece-project beside this checkout; one worker: Kong rate-limits per client address
```

The tests that send email need a mailbox, and are skipped without `MAILBOX_URL`. The tests of Organisation settings need the platform started with `FIRST_ADMIN=test-dev`. `.github/workflows/e2e.yml` shows how to do both before the stack starts. The mailbox changes the platform checkout's `compose.base.yaml` and `.env`, so use a checkout you can throw away.

## Deploy on Coolify

The alpha deploys as one image, `ghcr.io/outer-pale/setpiece-alpha-web` (the web app and the session helper), which the `image` workflow publishes for each commit on `main` once its `ci` run passes, as `:main` and `:sha-<commit>`, and for every `v*` tag as that tag. Coolify runs it from `compose.coolify.yaml` and gives it its HTTPS domain. The Setpiece platform runs beside it on the same server, deployed by set-piece-project's `scripts/deploy` (or `scripts/up`) as usual, and the helper reaches Kong on the platform's `setpiece_edge` network. `scripts/coolify-check <tag>` runs the image from that file as Coolify will, and CI runs it on every change.

### 1. The platform

Deploy a set-piece-project release that has the alpha's client in its realm (OP-463, after `v1.0.0-rc.4`). Coolify's proxy holds port 443, so Kong publishes 8443. In the platform checkout's `.env` (here `/opt/stacks/set-piece-project`), before `scripts/deploy <version>`:

```sh
KONG_PUBLISH_PORT=8443
PUBLIC_URL=https://<server name>:8443
ALPHA_WEB_ORIGIN=https://<the alpha's domain>
```

`PUBLIC_URL` is where browsers reach Keycloak's sign-in pages. Kong serves the certificate `scripts/secrets-init` made, so browsers warn on the sign-in page until you trust `secrets/kong_tls.crt` on each machine. The helper trusts it already, by its name `kong`. Keep that certificate: a real one would not name `kong`, and the helper's calls to Kong would then fail TLS.

A deployed realm has no people. Make each one in an organisation from `deploy/tenants.yaml`, with an email address and a temporary password of 12 or more characters. Keycloak makes them choose their own the first time they sign in:

```sh
cd /opt/stacks/set-piece-project
read -rs PASSWORD && export PASSWORD   # the new person's temporary password, then Enter
ADMIN_PASSWORD=$(cat secrets/keycloak_admin_password) && export ADMIN_PASSWORD
docker exec -i -e ADMIN_PASSWORD -e PASSWORD \
  -e NEW_USERNAME=alice -e FIRST=Alice -e LAST=Example -e EMAIL=alice@example.com -e ORGANISATION=Development \
  setpiece-keycloak-1 bash <<'SH'
set -eu
kc=/opt/keycloak/bin/kcadm.sh
$kc config credentials --server http://localhost:8080 --realm master --user admin --password "$ADMIN_PASSWORD" > /dev/null
$kc create users -r setpiece -s username="$NEW_USERNAME" -s enabled=true -s emailVerified=true \
  -s firstName="$FIRST" -s lastName="$LAST" -s email="$EMAIL"
$kc set-password -r setpiece --username "$NEW_USERNAME" --new-password "$PASSWORD" --temporary
user=$($kc get users -r setpiece -q username="$NEW_USERNAME" -q exact=true --fields id --format csv --noquotes)
org=$($kc get organizations -r setpiece -q search="$ORGANISATION" -q exact=true --fields id --format csv --noquotes)
$kc create "organizations/$org/members" -r setpiece -b "\"$user\""
SH
unset PASSWORD ADMIN_PASSWORD
```

Once the platform can send email (set-piece-project's `docs/coolify.md`, "Email"), the sign-in page also offers a link for a forgotten password. Someone without an email address is told the same as everyone else but gets no email, so give everyone one. Until then, give a person who forgot theirs a new temporary password:

```sh
cd /opt/stacks/set-piece-project
read -rs PASSWORD && export PASSWORD   # the new temporary password, then Enter
ADMIN_PASSWORD=$(cat secrets/keycloak_admin_password) && export ADMIN_PASSWORD
docker exec -i -e ADMIN_PASSWORD -e PASSWORD -e THEIR_USERNAME=alice setpiece-keycloak-1 bash <<'SH'
set -eu
kc=/opt/keycloak/bin/kcadm.sh
$kc config credentials --server http://localhost:8080 --realm master --user admin --password "$ADMIN_PASSWORD" > /dev/null
$kc set-password -r setpiece --username "$THEIR_USERNAME" --new-password "$PASSWORD" --temporary
SH
unset PASSWORD ADMIN_PASSWORD
```

### 2. The image

The package is private unless you make it public in the organisation's package settings. If it stays private, log the server's Docker in once with a token that has `read:packages`: `docker login ghcr.io -u <your GitHub login>`.

### 3. Coolify

1. New resource, Docker Compose, from the public repository `https://github.com/Outer-Pale/setpiece-alpha-web`, branch `main`, compose file `/compose.coolify.yaml`.
2. On the `session` service, set the domain with the container's port: `https://<the alpha's domain>:8080`.
3. Set these environment variables, adding any that Coolify does not list (it may not list `SETPIECE_DIR`, which only the volumes use; without it the start fails with "bind source path does not exist"):

   | Variable | Value |
   | --- | --- |
   | `ORIGIN` | `https://<the alpha's domain>`, the same as the platform's `ALPHA_WEB_ORIGIN` |
   | `PUBLIC_URL` | the platform's `PUBLIC_URL` |
   | `SETPIECE_DIR` | the platform checkout, such as `/opt/stacks/set-piece-project` |
   | `SUPPORT_CONTACT` | optional: who people should ask for help, such as `Sam Lee (sam@example.com)`, shown as typed in error messages. Anyone who can open the app's page can read it. Set the same value in the platform's `.env` for the sign-in pages |
   | `ALPHA_IMAGE_TAG` | optional: `main` by default, or `sha-<commit>` or a `v*` tag to pin one build |

4. Deploy. Coolify waits for the image's health check; then open the domain and sign in.

Redeploying in Coolify pulls the newest `:main`. Sessions live only in the helper's memory, so a redeploy or restart signs everyone out. Kong rate-limits by client address. With this file the helper has one address for every browser, so all users share one limit. In set-piece-project's own Coolify stack (its `docs/coolify.md`) each browser address has its own limit: `TRUSTED_PROXIES` there tells the helper which proxy may name the browser, and Kong is set to trust the helper.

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
