-- PROJECT TITAN — PostgreSQL Migration 005 (Milestone 15):
-- Security Assessment Register, Beta Pilot Cohorts, DR Drill Runs & Legal Compliance Matrix.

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
  created_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pg_sec_findings_severity_status
  ON security_assessment_findings(severity, retest_status);

CREATE TABLE IF NOT EXISTS beta_pilot_cohorts (
  cohort_code TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  pilot_status TEXT NOT NULL DEFAULT 'PREPARED' CHECK (pilot_status IN ('PREPARED','ACTIVE','PAUSED_INCIDENT','CLOSED')),
  max_users INTEGER NOT NULL DEFAULT 25,
  auto_expand_blocked BOOLEAN NOT NULL DEFAULT TRUE,
  require_staging_validated BOOLEAN NOT NULL DEFAULT TRUE,
  require_security_readiness BOOLEAN NOT NULL DEFAULT TRUE,
  consent_version TEXT NOT NULL DEFAULT 'v1.15-pilot',
  terms_version TEXT NOT NULL DEFAULT 'v1.15-pilot',
  incident_stop_active BOOLEAN NOT NULL DEFAULT FALSE,
  incident_stop_reason TEXT NOT NULL DEFAULT '',
  suspended_capabilities_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_by TEXT NOT NULL DEFAULT 'SYSTEM',
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS dr_drill_runs (
  id TEXT PRIMARY KEY,
  drill_type TEXT NOT NULL CHECK (drill_type IN ('SQLITE_BACKUP_RESTORE','CLOUDSQL_READINESS','ROLLBACK_SIMULATION')),
  backup_file TEXT NOT NULL,
  backup_sha256 TEXT NOT NULL,
  integrity_verified BOOLEAN NOT NULL DEFAULT FALSE,
  restored_table_count INTEGER NOT NULL DEFAULT 0,
  restored_row_parity BOOLEAN NOT NULL DEFAULT FALSE,
  observed_rto_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
  target_rto_seconds INTEGER NOT NULL DEFAULT 3600,
  observed_rpo_seconds DOUBLE PRECISION NOT NULL DEFAULT 0,
  target_rpo_seconds INTEGER NOT NULL DEFAULT 300,
  passed BOOLEAN NOT NULL DEFAULT FALSE,
  operator_email TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  executed_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pg_dr_drill_runs_executed
  ON dr_drill_runs(executed_at_utc DESC);

CREATE TABLE IF NOT EXISTS legal_compliance_reviews (
  id TEXT PRIMARY KEY,
  jurisdiction TEXT NOT NULL,
  regulatory_domain TEXT NOT NULL,
  requirement_summary TEXT NOT NULL,
  titan_current_posture TEXT NOT NULL,
  review_status TEXT NOT NULL DEFAULT 'PENDING_QUALIFIED_LEGAL_REVIEW'
    CHECK (review_status IN ('PENDING_QUALIFIED_LEGAL_REVIEW','IN_COUNSEL_REVIEW','APPROVED_WITH_CONDITIONS','BLOCKED_REQUIRES_LICENSE')),
  blocking_for_live_launch BOOLEAN NOT NULL DEFAULT TRUE,
  counsel_notes TEXT NOT NULL DEFAULT '',
  updated_at_utc TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_pg_legal_compliance_jurisdiction
  ON legal_compliance_reviews(jurisdiction, regulatory_domain);
