-- PostgreSQL Migration 003: Milestone 13 Controlled Global Beta, Research Reports & Feature Flags
-- Exact 40-table parity with SQLite WAL.

CREATE TABLE IF NOT EXISTS user_account_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  terms_version TEXT NOT NULL DEFAULT '2026-04-v1',
  privacy_version TEXT NOT NULL DEFAULT '2026-04-v1',
  consent_accepted_at_utc TIMESTAMPTZ,
  invite_code_used TEXT,
  deactivated_at_utc TIMESTAMPTZ,
  deletion_requested_at_utc TIMESTAMPTZ,
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS beta_config (
  id TEXT PRIMARY KEY,
  registration_mode TEXT NOT NULL DEFAULT 'OPEN',
  max_beta_users INTEGER NOT NULL DEFAULT 250,
  active_terms_version TEXT NOT NULL DEFAULT '2026-04-v1',
  active_privacy_version TEXT NOT NULL DEFAULT '2026-04-v1',
  updated_by TEXT NOT NULL,
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS beta_invitations (
  code TEXT PRIMARY KEY,
  email TEXT,
  assigned_role TEXT NOT NULL DEFAULT 'VIEWER',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  invited_by TEXT NOT NULL,
  redeemed_by_user_id TEXT,
  expires_at_utc TIMESTAMPTZ NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS feature_flags (
  flag_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  rollout_stage TEXT NOT NULL DEFAULT 'BETA',
  updated_by TEXT NOT NULL,
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'MEDIUM',
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS research_reports (
  id TEXT PRIMARY KEY,
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  classification TEXT NOT NULL,
  data_mode TEXT NOT NULL,
  report_json JSONB NOT NULL,
  created_by TEXT NOT NULL,
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pg_beta_invitations_status ON beta_invitations(status, expires_at_utc);
CREATE INDEX IF NOT EXISTS idx_pg_user_feedback_user_status ON user_feedback(user_id, status, created_at_utc DESC);
CREATE INDEX IF NOT EXISTS idx_pg_research_reports_inst_ver ON research_reports(instrument_id, version DESC);
CREATE INDEX IF NOT EXISTS idx_pg_user_profiles_status ON user_account_profiles(status);
