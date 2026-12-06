DROP INDEX IF EXISTS idx_watchlists_user;
DROP TABLE IF EXISTS watchlists;
DELETE FROM schema_migrations WHERE version = '003_watchlists';
