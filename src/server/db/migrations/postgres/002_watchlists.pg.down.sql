DROP INDEX IF EXISTS idx_pg_watchlists_user;
DROP TABLE IF EXISTS watchlists;
DELETE FROM schema_migrations WHERE version = '002_watchlists.pg';
