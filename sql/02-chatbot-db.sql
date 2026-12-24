-- Separate database (not schema) for chat/conversation/audit data, with its own
-- read-write role that has ZERO grants on the ERP database.
--
-- A separate DATABASE rather than a separate schema in the same database is
-- deliberate: it means a mistaken `prisma migrate deploy` / `prisma db push` run
-- against the wrong DATABASE_URL cannot reach ERP tables even in principle,
-- because the role executing it has no grants there at all.
--
-- CORRECTION (found by actually testing this against a real database): Postgres
-- grants CONNECT on every database to the PUBLIC pseudo-role by default. This
-- script's original comment claimed isolation was automatic because chatbot_rw
-- is "never granted" access to the ERP database — that is FALSE. Verified live:
-- chatbot_rw could `psql -d <erp_db>` and run `SELECT 1` successfully purely via
-- the PUBLIC default, with zero explicit grant. The fix is the explicit REVOKE
-- below, which must be re-run (or already be in place) against every ERP
-- database this chatbot points at.
--
-- Run this as a superuser or a role with CREATEDB, against the Postgres SERVER
-- that hosts the ERP database (same instance, different database). Substitute
-- your real ERP database name for `master_system` below if it differs — this
-- script cannot infer it because it starts by connecting to a fresh session.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'chatbot_rw') THEN
    CREATE ROLE chatbot_rw WITH LOGIN;
  END IF;
END
$$;

-- A non-superuser (such as the RDS master user) may only create a database owned by another
-- role if it is a member of that role. Harmless for a superuser.
GRANT chatbot_rw TO CURRENT_USER;

-- CREATE DATABASE cannot run inside DO $$ ... $$ or a transaction block; run it
-- separately and skip if it already exists.
SELECT 'CREATE DATABASE chatbot OWNER chatbot_rw'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'chatbot')
\gexec

-- THE ACTUAL ISOLATION STEP. Run while still connected to the ERP database
-- (this script assumes it was invoked with `psql -d <erp_db> -f 02-chatbot-db.sql`,
-- matching 01-chatbot-ro-role.sql's convention — current_database() below
-- resolves to whatever database that connection is against). Revoking
-- PUBLIC's default CONNECT grant affects every role without an explicit
-- grant on this database — verified safe against a real database: the
-- database owner and any role with an explicit `GRANT CONNECT` (e.g.
-- chatbot_ro from 01-chatbot-ro-role.sql) are unaffected.
SELECT format('REVOKE CONNECT ON DATABASE %I FROM PUBLIC', current_database())
\gexec
SELECT format('REVOKE ALL ON DATABASE %I FROM chatbot_rw', current_database())
\gexec

-- Switch connections to the NEW chatbot database for everything below — this
-- is a psql meta-command, not SQL, so it only works via `psql -f` or an
-- interactive psql session (not via a driver's single-statement exec).
\connect chatbot

GRANT ALL PRIVILEGES ON DATABASE chatbot TO chatbot_rw;
GRANT ALL PRIVILEGES ON SCHEMA public TO chatbot_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO chatbot_rw;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO chatbot_rw;

-- Verification, run manually after applying this script (substitute your
-- real ERP database name):
--   PGPASSWORD=... psql -U chatbot_rw -d chatbot -h localhost -c "SELECT 1;"       -- must succeed
--   PGPASSWORD=... psql -U chatbot_rw -d <erp_db> -h localhost -c "SELECT 1;"      -- MUST fail with
--                                                                                     -- "permission denied for database"
