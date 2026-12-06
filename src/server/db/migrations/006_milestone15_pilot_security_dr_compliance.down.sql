-- Rollback Migration 006 (Milestone 15)
DROP INDEX IF EXISTS idx_legal_compliance_jurisdiction;
DROP TABLE IF EXISTS legal_compliance_reviews;

DROP INDEX IF EXISTS idx_dr_drill_runs_executed;
DROP TABLE IF EXISTS dr_drill_runs;

DROP TABLE IF EXISTS beta_pilot_cohorts;

DROP INDEX IF EXISTS idx_sec_findings_severity_status;
DROP TABLE IF EXISTS security_assessment_findings;

DELETE FROM schema_migrations WHERE version = '006_milestone15_pilot_security_dr_compliance';
