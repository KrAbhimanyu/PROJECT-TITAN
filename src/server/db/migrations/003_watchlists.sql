-- PROJECT TITAN — Migration 003: Persisted Watchlists
CREATE TABLE IF NOT EXISTS watchlists (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  instrument_symbol TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at_utc TEXT NOT NULL,
  UNIQUE(user_id, instrument_symbol)
);

CREATE INDEX IF NOT EXISTS idx_watchlists_user ON watchlists(user_id, created_at_utc DESC);
