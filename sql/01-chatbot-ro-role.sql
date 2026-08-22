-- Read-only Postgres role for the chatbot service, scoped to the EXISTING ERP database.
-- Idempotent: safe to re-run against an existing database.
--
-- This is Invariant #1 from CLAUDE.md: "Mutation is impossible", enforced by Postgres
-- grants rather than application code. Nothing downstream of this role can write,
-- no matter what a compromised prompt, a buggy tool, or a future engineer's mistake does.
--
-- Run this against the SAME database the backend uses (identify it from the backend's
-- DATABASE_URL). Requires a superuser or the database owner.

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'chatbot_ro') THEN
    -- Password is set separately via ALTER ROLE ... WITH PASSWORD, kept out of this file.
    CREATE ROLE chatbot_ro WITH LOGIN;
  END IF;
END
$$;

-- Force every session opened by this role into read-only mode at the transaction level,
-- independent of anything the application does. This is the backstop behind the
-- application-level `applyFirmScope` brand check.
ALTER ROLE chatbot_ro SET default_transaction_read_only = on;

-- Bound how long a single statement / idle-in-transaction session may run. A generated
-- query or a stuck connection must not be able to hold locks or burn resources indefinitely.
ALTER ROLE chatbot_ro SET statement_timeout = '8s';
ALTER ROLE chatbot_ro SET idle_in_transaction_session_timeout = '10s';
ALTER ROLE chatbot_ro SET lock_timeout = '3s';

-- Connect + read on the current database and its public schema only.
-- GRANT ... ON DATABASE requires a literal identifier, not a function call —
-- current_database() is not accepted here (confirmed: "syntax error at or
-- near '('" when this script originally tried it). \gexec builds and runs
-- the real GRANT dynamically so this file stays portable across DB names.
SELECT format('GRANT CONNECT ON DATABASE %I TO chatbot_ro', current_database())
\gexec
GRANT USAGE ON SCHEMA public TO chatbot_ro;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO chatbot_ro;

-- Any table created AFTER this script runs (future migrations in the backend repo)
-- is readable too, by default — but still never writable.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT ON TABLES TO chatbot_ro;

-- Explicitly revoke everything else, in case chatbot_ro was ever a member of a role
-- with broader grants. Defense in depth: this line should be a no-op on a fresh role.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM chatbot_ro;
REVOKE CREATE ON SCHEMA public FROM chatbot_ro;

-- Revoke-then-regrant CONNECT: defense in depth against chatbot_ro ever having
-- picked up broader database-level grants. Both use \gexec for the same
-- literal-identifier reason as above.
SELECT format('REVOKE ALL ON DATABASE %I FROM chatbot_ro', current_database())
\gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO chatbot_ro', current_database())
\gexec

-- chatbot_ro must have ZERO grants on the separate chat database (created by
-- 02-chatbot-db.sql). That isolation is structural (different database, different
-- role) and requires no statement here — this file only ever touches the ERP database.

-- Verification query — run manually after applying this script:
--   SET ROLE chatbot_ro;
--   CREATE TEMP TABLE _t (x int);   -- must fail: "permission denied for schema pg_temp" is fine
--                                    -- (temp tables are session-local; the real check is:)
--   INSERT INTO login (username, password, role, firm_name) VALUES ('x','x','x','x');
--                                    -- MUST fail with "permission denied for table login"
--   RESET ROLE;
