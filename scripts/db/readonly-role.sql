-- Create the read-only Postgres role "ai_readonly" for the db-reader subagent (through the postgres-mcp MCP server).
--
-- Run it as a role with CREATEROLE that owns (or has GRANT OPTION on) the schemas/tables, on EACH database:
--   psql "<admin-uri>" -v ai_password='<password>' -f scripts/db/readonly-role.sql
-- Optional: -v owner_role=<role that runs migrations> so tables that role creates LATER also get SELECT.
-- Safe to run again (idempotent). Needs psql >= 10.
--
-- Note: default_transaction_read_only is only a default (a session can change it). The real barrier is
-- granting SELECT only, with no write/CREATE privileges. The other two layers are postgres-mcp
-- --access-mode=restricted and the .claude/hooks/guard-sql.sh hook.

\set ON_ERROR_STOP on

\if :{?ai_password}
\else
  \echo 'Missing password: add -v ai_password=...'
  \quit
\endif

-- 1. Role: LOGIN; the defaults are already NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS
SELECT format('CREATE ROLE ai_readonly LOGIN PASSWORD %L', :'ai_password')
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ai_readonly')
\gexec

ALTER ROLE ai_readonly WITH LOGIN CONNECTION LIMIT 5 PASSWORD :'ai_password';
ALTER ROLE ai_readonly SET default_transaction_read_only = on;
ALTER ROLE ai_readonly SET statement_timeout = '30s';
ALTER ROLE ai_readonly SET lock_timeout = '5s';
ALTER ROLE ai_readonly SET idle_in_transaction_session_timeout = '60s';

-- 2. Privileges: CONNECT + USAGE + SELECT, nothing else
SELECT format('GRANT CONNECT ON DATABASE %I TO ai_readonly', current_database())
\gexec

SELECT format('GRANT USAGE ON SCHEMA %I TO ai_readonly', nspname)
FROM pg_namespace
WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  AND nspname NOT LIKE 'pg_temp_%' AND nspname NOT LIKE 'pg_toast_temp_%'
\gexec

SELECT format('GRANT SELECT ON ALL TABLES IN SCHEMA %I TO ai_readonly', nspname)
FROM pg_namespace
WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  AND nspname NOT LIKE 'pg_temp_%' AND nspname NOT LIKE 'pg_toast_temp_%'
\gexec

-- 3. Tables created later: for the role running this script, and for owner_role if given
SELECT format('ALTER DEFAULT PRIVILEGES IN SCHEMA %I GRANT SELECT ON TABLES TO ai_readonly', nspname)
FROM pg_namespace
WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  AND nspname NOT LIKE 'pg_temp_%' AND nspname NOT LIKE 'pg_toast_temp_%'
\gexec

\if :{?owner_role}
SELECT format('ALTER DEFAULT PRIVILEGES FOR ROLE %I IN SCHEMA %I GRANT SELECT ON TABLES TO ai_readonly',
              :'owner_role', nspname)
FROM pg_namespace
WHERE nspname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
  AND nspname NOT LIKE 'pg_temp_%' AND nspname NOT LIKE 'pg_toast_temp_%'
\gexec
\endif

-- Optional (uncomment if needed):
-- Postgres < 15 grants CREATE on schema public to PUBLIC; revoke it so nobody (ai_readonly included) creates tables there:
--   REVOKE CREATE ON SCHEMA public FROM PUBLIC;
-- For postgres-mcp's statistics tools (analyze_db_health, get_top_queries):
--   GRANT pg_read_all_stats TO ai_readonly;

-- 4. Check
\echo 'Role ai_readonly:'
SELECT rolname, rolsuper, rolcreaterole, rolcreatedb, rolcanlogin, rolconnlimit, rolconfig
FROM pg_roles WHERE rolname = 'ai_readonly';
