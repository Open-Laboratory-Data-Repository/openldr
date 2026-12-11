# syntax=docker/dockerfile:1
# openldr-api — the backend/API image (no SPA; the studio image serves the UI).
# ---- build: install, build the server, produce a standalone deploy ----
# Third-party images come from our GHCR copies (deploy/third-party-images.json).
FROM ghcr.io/open-laboratory-data-repository/node:22-bookworm-slim@sha256:0e2e23be93fe1467322fb0f91add6c27aeb6329fadcf17e9dd6c50daa6fd62a9 AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm turbo build --filter @openldr/server --filter @openldr/cli
# pnpm deploy resolves the server's workspace deps into a self-contained dir (/deploy).
RUN pnpm --filter @openldr/server deploy --prod --legacy /deploy
# The operator CLI, deployed the same way into its own dir. It is NOT a dependency of the
# server — a separate deploy keeps the server's runtime tree unchanged. Shipping it here
# rather than as a sixth image is deliberate: every workspace package the CLI needs is already
# in this image via @openldr/bootstrap, and a new GHCR package defaults to PRIVATE, where one
# private image aborts the whole `docker compose pull`.
RUN pnpm --filter @openldr/cli deploy --prod --legacy /deploy-cli
# Bundled, license-safe terminology fixtures (FHIR R4 ValueSet catalog + full UCUM). @openldr/db
# resolves these at runtime relative to the server bundle (dist/../fixtures/fhir), but pnpm deploy
# carries only code, not packages/db's data dir — so stage them explicitly. Without this the
# first-boot seed logs "fixture missing" and coded form-fields come up with no terminology.
RUN mkdir -p /deploy/fixtures/fhir && cp packages/db/fixtures/fhir/*.gz /deploy/fixtures/fhir/
# Same resolution rule, different bundle directory: the CLI's copy of @openldr/db computes
# <cli-dist>/../fixtures/fhir, so it needs its own staged copy. Without it `openldr db seed`
# and the terminology commands come up with no terminology inside the container.
RUN mkdir -p /deploy-cli/fixtures/fhir && cp packages/db/fixtures/fhir/*.gz /deploy-cli/fixtures/fhir/

# ---- runtime: slim node, non-root, API-only (no SPA — WEB_DIST_DIR unset) ----
FROM ghcr.io/open-laboratory-data-repository/node:22-bookworm-slim@sha256:0e2e23be93fe1467322fb0f91add6c27aeb6329fadcf17e9dd6c50daa6fd62a9 AS runtime
LABEL org.opencontainers.image.source="https://github.com/Open-Laboratory-Data-Repository/openldr"
ENV NODE_ENV=production
ENV PORT=3000
# ⛔ The version this install reports — the About card, /api/update, and `openldr update check`
# all read it via readAppVersion(). Without it that function falls back to the nearest
# package.json, which inside this image is /app/package.json: @openldr/server's OWN version, not
# the release. Measured on the published 0.1.1 image: it reported 0.1.0. build-and-push.sh passes
# the root package.json version here. Left empty the fallback still applies, so a plain
# `docker build` with no --build-arg behaves exactly as it did before.
ARG APP_VERSION=""
ENV APP_VERSION=${APP_VERSION}
WORKDIR /app
COPY --from=build /deploy /app
# The operator CLI at a fixed path. install/install.sh's `openldr` wrapper hardcodes
# /app/cli/dist/index.js — changing this path breaks every installed wrapper already on disk.
COPY --from=build /deploy-cli /app/cli
# No WEB_DIST_DIR / no /app/web: app.ts guards SPA serving on existsSync(webDist), so with the
# default path absent the server runs API + /health only. The studio image owns the SPA.
# Backups (design 2026-12-11-openldr-backup): pg_dump and psql for the bundled PostgreSQL 16.
# Bookworm's own client is 15, and pg_dump 15 refuses to dump a 16 server, so the client comes from
# the PostgreSQL project's apt repository. curl and gnupg are only for adding it, and go again.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && install -d /usr/share/postgresql-common/pgdg \
 && curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc \
 && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends postgresql-client-16 \
 && apt-get purge -y curl && apt-get autoremove -y \
 && rm -rf /var/lib/apt/lists/*
# Group 10001 by number: trust-init gives the install's .env to it so a backup can read it. A bare
# `useradd --system` picks the next free system group (999 in one build), which nothing outside knows.
RUN groupadd --system --gid 10001 openldr && useradd --system --uid 10001 --gid 10001 openldr && chown -R openldr /app
# The backups volume's mount point. A new named volume takes the owner of the folder it is mounted
# on, so the api's user can write its backups there (it cannot write the install's ./data on Linux).
RUN mkdir -p /var/lib/openldr-backups && chown openldr:openldr /var/lib/openldr-backups && chmod 700 /var/lib/openldr-backups
USER openldr
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=10 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/index.js"]
