# syntax=docker/dockerfile:1
#
# Chatbot service image: builds the widget bundle, generates the Prisma clients,
# and runs the Bun/Hono service. Postgres and Redis are NOT in this image.
#
# Build prerequisite (fonts are gitignored, so they must exist in the build context):
#   bash scripts/build-report-fonts.sh
# The letterhead logo is optional (reports fall back to a text-only letterhead).

FROM oven/bun:1 AS base
WORKDIR /app
# Prisma's query engine needs OpenSSL; CA certs are needed for HTTPS calls to OpenAI.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# ---- deps: install once, cached until a manifest changes ---------------------------------
FROM base AS deps
COPY package.json bun.lock bunfig.toml ./
COPY packages/service/package.json packages/service/
COPY packages/widget/package.json packages/widget/
COPY packages/report-kit/package.json packages/report-kit/
RUN bun install --frozen-lockfile || bun install

# ---- build: Prisma clients + widget bundle -----------------------------------------------
FROM deps AS build
COPY . .
# Fail early and clearly if the PDF fonts are missing.
RUN test -f packages/report-kit/src/assets/fonts/NotoSans-Regular.ttf \
 || (echo "ERROR: report fonts missing. Run: bash scripts/build-report-fonts.sh" && exit 1)
RUN bun run db:generate
RUN node scripts/build-widget.mjs

# ---- runtime ------------------------------------------------------------------------------
FROM base AS runtime
ENV NODE_ENV=production
COPY --from=build /app /app
RUN chmod +x /app/docker/entrypoint.sh && chown -R bun:bun /app
USER bun
WORKDIR /app/packages/service
EXPOSE 5100
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD bun -e "fetch('http://localhost:'+(process.env.PORT||5100)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/app/docker/entrypoint.sh"]
CMD ["bun", "src/server.ts"]
