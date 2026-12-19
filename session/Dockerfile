# syntax=docker/dockerfile:1
# Build from the workspace root, with the package token as a BuildKit secret (the pattern of
# set-piece-project's services/edge-auth/Dockerfile):
#   docker build -f session/Dockerfile --secret id=npm,src=$HOME/.config/setpiece/packages-token .
# The token reaches the build only through the secret mount and is never written to a layer.

FROM node:26-slim@sha256:0266f6c9d930c7e62881a56f737231ea23fc02b0e96703da0784a09032f71389 AS build
WORKDIR /repo
RUN npm install --global pnpm@12.29.0
COPY . .
# The web app is built here too and served from /app/public (OP-432). COMMIT is the build stamp's commit
# (AF-07), since the build context has no .git.
ARG COMMIT=dev
RUN --mount=type=secret,id=npm \
    printf '//npm.pkg.github.com/:_authToken=%s\n' "$(cat /run/secrets/npm)" > /tmp/npmrc \
    && export NPM_CONFIG_USERCONFIG=/tmp/npmrc \
    && pnpm --filter session deploy --prod /out \
    && pnpm install --frozen-lockfile --filter web \
    && COMMIT="$COMMIT" pnpm --filter web build \
    && cp -r web/dist /out/public \
    ; status=$? ; rm -f /tmp/npmrc ; exit $status

# The chassis base image (distroless, node at /nodejs/bin/node, user nonroot 65532), at the digest
# set-piece-project's services pin.
FROM ghcr.io/outer-pale/chassis-base@sha256:c28435683f9605cf596c785ee8b142396a652a0198203772f6b9e1e03c23c1a4
WORKDIR /app
COPY --from=build /out/ /app/
USER nonroot
EXPOSE 8080
HEALTHCHECK --interval=5s --timeout=3s --start-period=30s --retries=3 \
    CMD ["/nodejs/bin/node", "/app/node_modules/@outer-pale/chassis-core/bin/health.js"]
CMD ["--import", "/app/src/telemetry.ts", "/app/src/main.ts"]
