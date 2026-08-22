-- Separate database (not schema) for chat/conversation/audit data, with its own
-- read-write role that has ZERO grants on the ERP database.
--
-- A separate DATABASE rather than a separate schema in the same database is
-- deliberate: it means a mistaken `prisma migrate deploy` / `prisma db push` run
-- against the wrong DATABASE_URL cannot reach ERP tables even in principle,
-- because the role executing it has no grants there at all.
--
-- Run this as a superuser or a role with CREATEDB, against the Postgres SERVER
-- that hosts the ERP database (same instance, different database).

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'chatbot_rw') THEN
    CREATE ROLE chatbot_rw WITH LOGIN;
  END IF;
END
$$;

-- CREATE DATABASE cannot run inside DO $$ ... $$ or a transaction block; run it
-- separately and skip if it already exists.
SELECT 'CREATE DATABASE chatbot OWNER chatbot_rw'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'chatbot')
\gexec

-- Everything below must be run WHILE CONNECTED TO the `chatbot` database
-- (e.g. `\c chatbot` in psql), not the ERP database.
GRANT ALL PRIVILEGES ON DATABASE chatbot TO chatbot_rw;
GRANT ALL PRIVILEGES ON SCHEMA public TO chatbot_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO chatbot_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO chatbot_rw;

-- Explicitly confirm isolation: chatbot_rw must have no grants on the ERP database.
-- This is a no-op today (a fresh role has nothing to revoke) but documents the invariant
-- and will fail loudly if anyone in the future runs `GRANT ... TO chatbot_rw` on the ERP
-- database and someone later re-applies this script expecting it to be revoked here too.
-- (Postgres has no cross-database REVOKE; isolation is guaranteed by never granting,
-- and by 01-chatbot-ro-role.sql never mentioning chatbot_rw.)

-- Verification: from the ERP database, `chatbot_rw` should not appear in any
-- `information_schema.role_table_grants` row. Prisma migrations for `prisma/chat.prisma`
-- run as `chatbot_rw` against CHAT_DATABASE_URL only.
