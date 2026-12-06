-- Migration 004: Milestone 13 Controlled Global Beta, Institutional Research Reports & Operational Flags
-- Strictly forward-only, backward-compatible with all existing 34 tables and user records.

CREATE TABLE IF NOT EXISTS user_account_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  terms_version TEXT NOT NULL DEFAULT '2026-04-v1',
  privacy_version TEXT NOT NULL DEFAULT '2026-04-v1',
  consent_accepted_at_utc TEXT,
  invite_code_used TEXT,
  deactivated_at_utc TEXT,
  deletion_requested_at_utc TEXT,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS beta_config (
  id TEXT PRIMARY KEY,
  registration_mode TEXT NOT NULL DEFAULT 'OPEN',
  max_beta_users INTEGER NOT NULL DEFAULT 250,
  active_terms_version TEXT NOT NULL DEFAULT '2026-04-v1',
  active_privacy_version TEXT NOT NULL DEFAULT '2026-04-v1',
  updated_by TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS beta_invitations (
  code TEXT PRIMARY KEY,
  email TEXT,
  assigned_role TEXT NOT NULL DEFAULT 'VIEWER',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  invited_by TEXT NOT NULL,
  redeemed_by_user_id TEXT,
  expires_at_utc TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feature_flags (
  flag_key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1,
  rollout_stage TEXT NOT NULL DEFAULT 'BETA',
  updated_by TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'MEDIUM',
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'OPEN',
  created_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS research_reports (
  id TEXT PRIMARY KEY,
  instrument_id TEXT NOT NULL REFERENCES instruments(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  classification TEXT NOT NULL,
  data_mode TEXT NOT NULL,
  report_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_beta_invitations_status ON beta_invitations(status, expires_at_utc);
CREATE INDEX IF NOT EXISTS idx_user_feedback_user_status ON user_feedback(user_id, status, created_at_utc DESC);
CREATE INDEX IF NOT EXISTS idx_research_reports_inst_ver ON research_reports(instrument_id, version DESC);
CREATE INDEX IF NOT EXISTS idx_user_profiles_status ON user_account_profiles(status);

INSERT OR IGNORE INTO beta_config (
  id, registration_mode, max_beta_users, active_terms_version, active_privacy_version, updated_by, updated_at_utc
) VALUES (
  'default', 'OPEN', 250, '2026-04-v1', '2026-04-v1', 'SYSTEM_M13', '2026-04-01T00:00:00.000Z'
);

INSERT OR IGNORE INTO feature_flags (flag_key, label, description, enabled, rollout_stage, updated_by, updated_at_utc) VALUES
  ('company_intelligence_dossier', 'Company Intelligence Dossier', 'Structured multi-period company dossier with explicit provenance and unavailable-data reporting', 1, 'BETA', 'SYSTEM_M13', '2026-04-01T00:00:00.000Z'),
  ('versioned_research_reports', 'Versioned Research Reports', 'Save, version, compare, and export multi-agent institutional research dossiers', 1, 'BETA', 'SYSTEM_M13', '2026-04-01T00:00:00.000Z'),
  ('portfolio_digital_twin', 'Portfolio Digital Twin', 'Configurable multi-factor portfolio stress simulation and rebalance comparator', 1, 'BETA', 'SYSTEM_M13', '2026-04-01T00:00:00.000Z'),
  ('opportunity_risk_radar', 'Opportunity & Risk Radar', 'Quality-gated screening with non-advisory research classifications', 1, 'BETA', 'SYSTEM_M13', '2026-04-01T00:00:00.000Z'),
  ('live_broker_execution', 'Live Real-Money Broker Execution', 'Blocked pending broker OAuth, legal authorization, and Risk Guardian live certification', 0, 'DISABLED', 'SYSTEM_M13', '2026-04-01T00:00:00.000Z'),
  ('licensed_realtime_market_feeds', 'Licensed Real-Time Exchange Feeds', 'Requires active NSE/BSE/SIP redistribution licenses and signed vendor credentials', 0, 'DISABLED', 'SYSTEM_M13', '2026-04-01T00:00:00.000Z');
