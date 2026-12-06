-- PROJECT TITAN — Migration 006 (Milestone 15):
-- Security Assessment Vulnerability Register, Controlled Beta Pilot Cohorts,
-- Operational Resilience DR Drill Runs & Jurisdiction Legal/Compliance Readiness Matrix.

CREATE TABLE IF NOT EXISTS security_assessment_findings (
  id TEXT PRIMARY KEY,
  domain TEXT NOT NULL,
  title TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('CRITICAL','HIGH','MEDIUM','LOW','INFO')),
  business_impact TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'INTERNAL_PREFLIGHT' CHECK (source_type IN ('INTERNAL_PREFLIGHT','THIRD_PARTY_PENTEST','AUTOMATED_AUDIT')),
  remediation_owner TEXT NOT NULL,
  remediation_plan TEXT NOT NULL,
  retest_status TEXT NOT NULL DEFAULT 'OPEN' CHECK (retest_status IN ('OPEN','IN_REMEDIATION','READY_FOR_RETEST','VERIFIED_CLOSED','ACCEPTED_DEV_ONLY')),
  evidence_ref TEXT NOT NULL DEFAULT '',
  created_at_utc TEXT NOT NULL,
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_sec_findings_severity_status
  ON security_assessment_findings(severity, retest_status);

CREATE TABLE IF NOT EXISTS beta_pilot_cohorts (
  cohort_code TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  pilot_status TEXT NOT NULL DEFAULT 'PREPARED' CHECK (pilot_status IN ('PREPARED','ACTIVE','PAUSED_INCIDENT','CLOSED')),
  max_users INTEGER NOT NULL DEFAULT 25,
  auto_expand_blocked INTEGER NOT NULL DEFAULT 1,
  require_staging_validated INTEGER NOT NULL DEFAULT 1,
  require_security_readiness INTEGER NOT NULL DEFAULT 1,
  consent_version TEXT NOT NULL DEFAULT 'v1.15-pilot',
  terms_version TEXT NOT NULL DEFAULT 'v1.15-pilot',
  incident_stop_active INTEGER NOT NULL DEFAULT 0,
  incident_stop_reason TEXT NOT NULL DEFAULT '',
  suspended_capabilities_json TEXT NOT NULL DEFAULT '[]',
  updated_by TEXT NOT NULL DEFAULT 'SYSTEM',
  updated_at_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS dr_drill_runs (
  id TEXT PRIMARY KEY,
  drill_type TEXT NOT NULL CHECK (drill_type IN ('SQLITE_BACKUP_RESTORE','CLOUDSQL_READINESS','ROLLBACK_SIMULATION')),
  backup_file TEXT NOT NULL,
  backup_sha256 TEXT NOT NULL,
  integrity_verified INTEGER NOT NULL DEFAULT 0,
  restored_table_count INTEGER NOT NULL DEFAULT 0,
  restored_row_parity INTEGER NOT NULL DEFAULT 0,
  observed_rto_seconds REAL NOT NULL DEFAULT 0,
  target_rto_seconds INTEGER NOT NULL DEFAULT 3600,
  observed_rpo_seconds REAL NOT NULL DEFAULT 0,
  target_rpo_seconds INTEGER NOT NULL DEFAULT 300,
  passed INTEGER NOT NULL DEFAULT 0,
  operator_email TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  executed_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_dr_drill_runs_executed
  ON dr_drill_runs(executed_at_utc DESC);

CREATE TABLE IF NOT EXISTS legal_compliance_reviews (
  id TEXT PRIMARY KEY,
  jurisdiction TEXT NOT NULL,
  regulatory_domain TEXT NOT NULL,
  requirement_summary TEXT NOT NULL,
  titan_current_posture TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'PENDING_QUALIFIED_LEGAL_REVIEW'
    CHECK (review_status IN ('PENDING_QUALIFIED_LEGAL_REVIEW','IN_COUNSEL_REVIEW','APPROVED_WITH_CONDITIONS','BLOCKED_REQUIRES_LICENSE')),
  blocking_for_live_launch INTEGER NOT NULL DEFAULT 1,
  counsel_notes TEXT NOT NULL DEFAULT '',
  updated_at_utc TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_legal_compliance_jurisdiction
  ON legal_compliance_reviews(jurisdiction, regulatory_domain);
