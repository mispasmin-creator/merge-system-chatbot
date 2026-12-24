# Passary setup: PC and server

```
Browser ── ERP address /api/chatbot/* ──▶ Next.js ── CHATBOT_URL ──▶ chatbot :5100 ──▶ ERP database (read-only)
                                                                                 ├──▶ chatbot database
                                                                                 └──▶ Redis, OpenAI or Claude
```

Users sign in to the ERP as usual. There is no separate chatbot login.

## The AI key
The Super Admin enters it in the ERP: **Settings > Profile > AI Assistant Key**. It is checked with the provider, stored encrypted in the chatbot database and used at once, with no restart. It replaces any key in `.env`; removing it goes back to the `.env` key. If `JWT_SECRET_BACKEND` changes, enter the key again.

## Part A. On a PC (localhost)

### One time
1. Bun 1.3 or newer: `npm install -g bun@latest`, then `bun --version`.
2. In `merge-system-chatbot/.env` (copy `.env.example` if it does not exist):
   - `ANTHROPIC_API_KEY=` or `OPENAI_API_KEY=` (optional: the key can be entered in the ERP instead)
   - `JWT_SECRET_BACKEND=` the value of `JWT_SECRET` in `master-system-backend/.env`
   - your own local passwords in the two database URLs (letters, numbers, `_ . -`)
3. In `master-system-frontend/.env`: `CHATBOT_URL=http://localhost:5100`

### Every time
1. Start Docker Desktop and the ERP database and backend, as usual.
2. In `merge-system-chatbot`: `bun run local`. Wait for `chatbot service listening on :5100` and leave the window open. The first run takes longer. It creates the database logins, the `chatbot` database, Redis and the widget.
3. In `master-system-frontend`: `npm run dev`. Restart it if you just changed `.env`.
4. Open http://localhost:3000 and sign in. The green chat button is at the bottom right.

Checks: http://localhost:5100/readyz and http://localhost:3000/api/chatbot/healthz must both show `{"ok":true}`.

## Part B. On the server (EC2 + RDS + Vercel)

The chatbot runs on the backend's EC2 server, behind the same nginx, at `https://master.passaryrefractories.com/chatbot/`. No new domain, certificate or open port is needed.

Do it in this order. Users see nothing until step 5.

### 1. Database logins on RDS (once)
**This changes the production database server.** It adds two logins and one empty database named `chatbot`. It does not change ERP tables or data. Take an RDS snapshot first.

Before you start, list the logins on the server:
```sql
SELECT rolname FROM pg_roles WHERE rolcanlogin;
```
Script 02 stops logins without an explicit grant from connecting to the ERP database. The database owner is not affected. If another login needs access, run `GRANT CONNECT ON DATABASE <erp_db> TO <login>;` for it.

Use the **same database user as the backend's `DATABASE_URL`**, so that tables added later are readable too. On EC2, in the chatbot folder:
```bash
docker run --rm -it -v "$PWD/sql:/sql:ro" postgres:16-alpine \
  psql "host=<rds-host> port=5432 dbname=<erp_db> user=<db_user> sslmode=require"
```
Then inside psql (`\password` asks for the new password and does not show it):
```
\i /sql/01-chatbot-ro-role.sql
\password chatbot_ro
\i /sql/02-chatbot-db.sql
\password chatbot_rw
\q
```

### 2. Code and settings on EC2
```bash
git clone <chatbot repo> merge-system-chatbot && cd merge-system-chatbot
cp .env.production.example .env.production && chmod 600 .env.production && nano .env.production
```
No spaces after `=`, no quotes. If a password has special characters, URL-encode them.

| Name | Value |
|---|---|
| `ERP_DATABASE_URL_RO` | `postgresql://chatbot_ro:<password>@<rds-host>:5432/<erp_db>?schema=public&sslmode=require&sslrootcert=/app/certs/rds-global-bundle.pem&options=-c%20default_transaction_read_only%3Don` |
| `CHAT_DATABASE_URL` | `postgresql://chatbot_rw:<password>@<rds-host>:5432/chatbot?schema=public&sslmode=require&sslrootcert=/app/certs/rds-global-bundle.pem` |
| `JWT_SECRET_BACKEND` | exactly the production backend's `JWT_SECRET` |
| `ANTHROPIC_API_KEY`, `OPENAI_API_KEY` | leave empty and enter the key in the ERP after step 5, or fill in one as a fallback |
| `API_URL_BACKEND` | `https://master.passaryrefractories.com/api` |
| `FRONTEND_BASE_URL`, `CORS_ORIGINS` | the ERP site's address, for example `https://<erp-site>` |
| `CHAT_DOMAIN` | delete this line |
| `ERP_SERVICE_TOKEN` | leave empty (only for live stock answers) |

### 3. Start it
The server is a t3.small (2 GB). If `free -h` shows no swap, add some so the build does not run out of memory:
```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```
The image is about 1.3 GB, so check `df -h` too. Then:
```bash
docker compose -f docker-compose.ec2.yml up -d --build
docker compose -f docker-compose.ec2.yml logs chatbot    # "Boot self-tests passed", "listening on :5100"
curl http://127.0.0.1:5100/readyz                        # {"ok":true}
```

### 4. nginx
Inside the existing `server { ... }` block for `master.passaryrefractories.com` on port 443, add:
```nginx
location /chatbot/ {
    proxy_pass http://127.0.0.1:5100/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header Connection "";
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off;
    proxy_cache off;
    proxy_read_timeout 180s;
}
```
The `/` at the end of both `/chatbot/` and `:5100/` is required.
```bash
sudo nginx -t && sudo systemctl reload nginx
curl https://master.passaryrefractories.com/chatbot/readyz    # {"ok":true}
```

### 5. Turn it on in Vercel
1. Deploy the frontend code that contains `components/ChatbotLoader.tsx`.
2. Frontend project, Settings, Environment Variables, Production: `CHATBOT_URL` = `https://master.passaryrefractories.com/chatbot` (no `/` at the end).
3. Redeploy. The value is read during the build.
4. Check `https://<erp-site>/api/chatbot/healthz`. Sign in as Super Admin, save the AI key in Settings > Profile, and ask a question.

**Turn it off:** delete `CHATBOT_URL` in Vercel and redeploy.
**Update it:** `git pull && docker compose -f docker-compose.ec2.yml up -d --build`

## After ERP changes
The chatbot keeps copies of the ERP's table list and page list. After the backend schema or the frontend pages change, run these with the three repos side by side, then test and redeploy:
```bash
bash scripts/vendor-erp-schema.sh
bash scripts/vendor-system-registry.sh
node scripts/vendor-deeplink-paths.mjs
bun run db:generate && bun test
```
A new table stays unavailable to the assistant until it is added to `modelRegistry.ts`; the tests fail as a reminder.

## Problems

| What you see | Cause and fix |
|---|---|
| No chat button | `CHATBOT_URL` is not set, or the frontend was not restarted (PC) or redeployed (Vercel) |
| "AI key is missing or not working" | Super Admin: check the key in Settings > Profile, and the credit on the provider's account |
| "Session expired" for everyone | `JWT_SECRET_BACKEND` differs from the backend's `JWT_SECRET` |
| `/api/chatbot/healthz` gives 500 or 502 | The chatbot is not running |
| Answers appear all at once, or stop midway | `proxy_buffering off` or `proxy_read_timeout` is missing in nginx |
| A user has no access | Their ERP page access has no Purchase, Order, Production or Inventory page, or their firm is empty |
| The service stops at start with a read-only error | `ERP_DATABASE_URL_RO` is not using `chatbot_ro` |
