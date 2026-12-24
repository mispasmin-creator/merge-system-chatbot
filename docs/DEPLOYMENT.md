# Deployment

> For the Passary server (EC2 + nginx + Vercel) follow [PASSARY_SETUP.md](PASSARY_SETUP.md). This page covers a separate server with its own domain.

Stack: **Caddy (HTTPS) -> chatbot service -> Redis**, using your existing PostgreSQL server for both the ERP database (read-only) and the chat database.

## Prerequisites
1. A server with Docker and Docker Compose, ports 80 and 443 open, and a DNS name pointing at it (e.g. `chat.example.com`).
2. PostgreSQL reachable from that server, with the ERP database restored and the roles created (see "Database" below).
3. The report fonts. They are committed in `packages/report-kit/src/assets/fonts/`, so nothing to do on a normal clone. If they are ever missing, the Docker build fails early; regenerate them with `bash scripts/build-report-fonts.sh`. The PDF header is plain text, so no logo file is needed.
4. A valid LLM key (`OPENAI_API_KEY` **or** `ANTHROPIC_API_KEY`; set `LLM_PROVIDER` if both are present) and the backend's `JWT_SECRET`.

## Database (once per environment)
Run the setup script on a machine that has `psql`, against the ERP database server:

- Windows: `powershell -ExecutionPolicy Bypass -File scripts\setup-local-db.ps1`
- Elsewhere: run `sql/01-chatbot-ro-role.sql` and `sql/02-chatbot-db.sql` with `psql -d <erp_db> -f ...`, then `ALTER ROLE chatbot_ro WITH PASSWORD '...'` and `ALTER ROLE chatbot_rw WITH PASSWORD '...'`.

These files use psql meta-commands, so they will not run in pgAdmin's or Azure Data Studio's query window.

The chat tables are created automatically when the container starts (`prisma migrate deploy`, see `docker/entrypoint.sh`). This includes `20261207000000_report_artifacts_and_result_sets`, which the PDF/Excel report feature needs: if a deployment skips migrations (`SKIP_MIGRATIONS=1`), run `bun run db:migrate:chat` once, otherwise saving a report fails with a database error.

## Run
```bash
cp .env.production.example .env.production   # fill in every value
docker compose --env-file .env.production up -d --build
docker compose logs -f chatbot               # expect: "Boot self-tests passed" and "listening on :5100"
curl https://chat.example.com/healthz        # {"ok":true}
curl https://chat.example.com/readyz         # checks both databases and Redis
```

## Deploying on Render
Render builds from GitHub and has no docker-compose or Caddy (it provides HTTPS itself).
1. New > Web Service (or New > Blueprint, which reads `render.yaml`), runtime **Docker**, this repo and branch.
2. Create a **Key Value** (Redis) instance and use its internal URL as `REDIS_URL` (the Blueprint does this for you).
3. Environment tab: add the variables from `.env.production.example`. Leave out `CHAT_DOMAIN`. Render sets `PORT` itself. `API_URL_BACKEND` must be a valid URL (not empty).
4. Health check path: `/healthz`.
5. Database URLs must use the real database hostname (not `host.docker.internal`), and the databases must accept connections from Render.
6. The widget script is then at `https://<service>.onrender.com/embed/v1/widget.js`.

## What each piece does
- **Caddy** terminates HTTPS (automatic Let's Encrypt certificates when `CHAT_DOMAIN` is a real DNS name), adds security headers, and proxies to the service with response buffering off so streamed answers arrive token by token.
- **chatbot** is the Bun service. It refuses to start if the ERP role is not read-only.
- **Redis** holds rate limits and daily token budgets, persisted on a volume.
- Only Caddy publishes ports. The chatbot and Redis are not reachable from outside.

## Operations
- Update: `git pull && docker compose --env-file .env.production up -d --build`. Widget changes need no frontend rebuild (the bootstrap URL is stable).
- Logs: `docker compose logs -f chatbot`. Secrets are redacted at boot; never log tokens.
- Rotate a secret: edit `.env.production`, then `docker compose --env-file .env.production up -d`.
- Skip migrations for a one-off start: set `SKIP_MIGRATIONS=1` in `.env.production`.
- Backups: back up the `chatbot` database (conversations and audit). The ERP database is backed up by its owner.

## Before going live
- `CORS_ORIGINS` lists only the ERP frontend's real origin (`https://...`), never `*`.
- `JWT_SECRET_BACKEND` is the production secret, held only in `.env.production`.
- `ERP_DATABASE_URL_RO` uses the `chatbot_ro` login, never `postgres`, and keeps `options=-c%20default_transaction_read_only%3Don`.
- For AWS RDS, add `sslmode=require&sslrootcert=/app/certs/rds-global-bundle.pem` to both database URLs. The CA bundle is in `certs/` and is copied into the image.
- In `.env.production`, write values with no space after `=` and no quotes. Docker keeps a leading space as part of the value, which makes `JWT_SECRET_BACKEND` fail to match (every user then gets "Session expired"). The service trims the secrets and database URLs itself, but other values are taken as written.
- Run `bun run eval` against the deployed URL and check the pass rate and latency (see [HANDOVER.md](HANDOVER.md)).

The image was built and run on 2026-12-05 (Docker 29.10, image about 1.2 GB): it applied the chat migrations, passed the read-only self-test, verified a login token and answered a question end to end.
