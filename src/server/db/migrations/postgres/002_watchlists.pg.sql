-- PROJECT TITAN — PostgreSQL 16+ Migration 002: Persisted Watchlists
CREATE TABLE IF NOT EXISTS watchlists (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  instrument_symbol TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, instrument_symbol)
);

CREATE INDEX IF NOT EXISTS idx_pg_watchlists_user ON watchlists(user_id, created_at_utc DESC);
