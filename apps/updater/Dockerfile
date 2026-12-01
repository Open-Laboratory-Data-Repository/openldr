# syntax=docker/dockerfile:1
# openldr-updater: the Docker self-update helper (central management slice 5). Added to an install
# only by `install.sh --self-update` (deploy/install/docker-compose.updater.yml).
# Third-party images come from our GHCR copies (deploy/third-party-images.json).
# ---- build: one bundled main.js, so the runtime needs no node_modules ----
FROM ghcr.io/open-laboratory-data-repository/node:22-bookworm-slim@sha256:0e2e23be93fe1467322fb0f91add6c27aeb6329fadcf17e9dd6c50daa6fd62a9 AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter @openldr/updater...
RUN pnpm --filter @openldr/updater build

# ---- runtime: the pinned Postgres image, so pg_dump and pg_restore match the server exactly ----
FROM ghcr.io/open-laboratory-data-repository/postgres:16-alpine@sha256:c32b2184365eb3594362023d00b676e8c2a242c3a4c910409444b0ba892eb92c AS runtime
RUN apk add --no-cache nodejs docker-cli docker-cli-compose
ARG APP_VERSION=""
ENV OPENLDR_UPDATER_VERSION=${APP_VERSION}
COPY --from=build /repo/apps/updater/dist/main.js /app/main.js
# Not Postgres's own entrypoint: this image runs no database. It runs as root, because it uses the
# Docker socket and gives files in the shared update volume to the api's user.
ENTRYPOINT []
CMD ["node", "/app/main.js"]
