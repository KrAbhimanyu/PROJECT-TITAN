-- Rollback PostgreSQL Migration 005 (Milestone 15)
DROP INDEX IF EXISTS idx_pg_legal_compliance_jurisdiction;
DROP TABLE IF EXISTS legal_compliance_reviews CASCADE;

DROP INDEX IF EXISTS idx_pg_dr_drill_runs_executed;
DROP TABLE IF EXISTS dr_drill_runs CASCADE;

DROP TABLE IF EXISTS beta_pilot_cohorts CASCADE;

DROP INDEX IF EXISTS idx_pg_sec_findings_severity_status;
DROP TABLE IF EXISTS security_assessment_findings CASCADE;

DELETE FROM schema_migrations WHERE version = '005_milestone15_pilot_security_dr_compliance.pg';
