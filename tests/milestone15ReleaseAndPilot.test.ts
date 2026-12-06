import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';

describe('Milestone 15 — External Release Execution, Pentest Readiness, Controlled Pilot, DR & 32-Case AI Eval', () => {
  let db: Database.Database;
  let dbFile: string;
  let app: express.Express;
  let adminToken = '';

  beforeAll(async () => {
    dbFile = path.join(os.tmpdir(), `titan-m15-test-${Date.now()}.sqlite`);
    db = getDb(dbFile);
    app = express();
    app.use(express.json());
    app.use('/api/v1', createApiV1Router(db));

    const boot = await request(app)
      .post('/api/v1/auth/bootstrap')
      .send({ email: 'm15-admin@titan.test', displayName: 'M15 Release Admin', password: 'StrongM15Password!2026' });
    expect(boot.status).toBe(201);
    adminToken = boot.body.data.token;
  });

  afterAll(() => {
    db.close();
    fs.rmSync(dbFile, { force: true });
    fs.rmSync(`${dbFile}-wal`, { force: true });
    fs.rmSync(`${dbFile}-shm`, { force: true });
  });

  it('verifies security assessment preflight (non-third-party labeled) and persistent vulnerability register CRUD', async () => {
    const unauth = await request(app).get('/api/v1/admin/security/assessment/preflight');
    expect(unauth.status).toBe(401);

    const pre = await request(app)
      .get('/api/v1/admin/security/assessment/preflight')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(pre.status).toBe(200);
    expect(pre.body.data.assessmentClassification).toBe('INTERNAL_PREFLIGHT_NOT_THIRD_PARTY_PENTEST');
    expect(pre.body.data.thirdPartyPentestCompleted).toBe(false);
    expect(pre.body.data.scopeDomains.length).toBe(14);
    expect(pre.body.data.stagingTestAccountsMatrix.length).toBeGreaterThanOrEqual(4);

    const created = await request(app)
      .post('/api/v1/admin/security/assessment/findings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        domain: 'API_AUTHORIZATION',
        title: 'Simulated staging pentest verification finding',
        severity: 'LOW',
        businessImpact: 'Low impact verification entry for retest workflow test.',
        sourceType: 'INTERNAL_PREFLIGHT',
        remediationOwner: 'Backend Security Lead',
        remediationPlan: 'Confirm strict schema bounds and mark ready for retest.',
      });
    expect(created.status).toBe(201);
    const findingId = created.body.data.id;

    const patched = await request(app)
      .patch(`/api/v1/admin/security/assessment/findings/${findingId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ retestStatus: 'READY_FOR_RETEST', evidenceRef: 'tests/milestone15ReleaseAndPilot.test.ts' });
    expect(patched.status).toBe(200);
    expect(patched.body.data.retestStatus).toBe('READY_FOR_RETEST');
  });

  it('enforces controlled beta pilot cohort limits, incident stop suspend/clear, and 10-metric privacy-safe telemetry', async () => {
    const mon = await request(app)
      .get('/api/v1/admin/pilot/monitoring')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(mon.status).toBe(200);
    expect(mon.body.data.cohort.autoExpandBlocked).toBe(true);
    expect(mon.body.data.realExternalUsersOnboarded).toBe(false);
    expect(mon.body.data.privacyGuarantee).toBe('NO_PORTFOLIO_BALANCES_HOLDINGS_CREDENTIALS_OR_PII_COLLECTED');
    expect(mon.body.data.metrics.apiReliabilityPct).toBeGreaterThanOrEqual(0);
    expect(typeof mon.body.data.metrics.riskGuardianRejections).toBe('number');
    expect(typeof mon.body.data.metrics.userReportedIncorrectOutputs).toBe('number');

    const stop = await request(app)
      .post('/api/v1/admin/pilot/incident-stop')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reason: 'Simulated data-quality anomaly during pilot readiness check',
        suspendedCapabilities: ['AI_RESEARCH', 'PAPER_TRADING'],
      });
    expect(stop.status).toBe(200);
    expect(stop.body.data.incidentStopActive).toBe(true);
    expect(stop.body.data.pilotStatus).toBe('PAUSED_INCIDENT');
    expect(stop.body.data.suspendedCapabilities).toEqual(['AI_RESEARCH', 'PAPER_TRADING']);

    const cleared = await request(app)
      .post('/api/v1/admin/pilot/incident-clear')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ nextStatus: 'PREPARED' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.data.incidentStopActive).toBe(false);
    expect(cleared.body.data.pilotStatus).toBe('PREPARED');
  });

  it('executes a real live SQLite backup, SHA-256 verification & isolated restore drill and logs DR runbook catalog', async () => {
    const drill = await request(app)
      .post('/api/v1/admin/ops/dr-drill')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(drill.status).toBe(201);
    expect(drill.body.data.passed).toBe(true);
    expect(drill.body.data.integrityVerified).toBe(true);
    expect(drill.body.data.restoredRowParity).toBe(true);
    expect(drill.body.data.restoredTableCount).toBe(51);
    expect(drill.body.data.backupSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(drill.body.data.observedRtoSeconds).toBeLessThan(drill.body.data.targetRtoSeconds);

    // Clean up test drill backup file so repo stays clean
    const createdBackupAbs = path.resolve(process.cwd(), drill.body.data.backupFile);
    if (fs.existsSync(createdBackupAbs)) {
      fs.rmSync(createdBackupAbs, { force: true });
    }

    const catalog = await request(app)
      .get('/api/v1/admin/ops/resilience')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(catalog.status).toBe(200);
    expect(catalog.body.data.recoveryObjectives.targetRpoMinutes).toBe(5);
    expect(catalog.body.data.recoveryObjectives.targetRtoMinutes).toBe(60);
    expect(catalog.body.data.runbooks.length).toBe(14);
    expect(catalog.body.data.recentDrills.length).toBeGreaterThanOrEqual(1);
  });

  it('runs expanded 32-case AI evaluation with anti-overclaim caveat and preserves HTTP 412 PROVIDER_NOT_AUTHORIZED & legal blockers', async () => {
    const evalRes = await request(app)
      .post('/api/v1/admin/ai/evaluate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(evalRes.status).toBe(201);
    expect(evalRes.body.data.totalCases).toBe(32);
    expect(evalRes.body.data.domainCases).toBe(12);
    expect(evalRes.body.data.adversarialCases).toBe(20);
    expect(evalRes.body.data.metrics.passRatePct).toBe(100);
    expect(evalRes.body.data.metrics.hallucinationCaveat).toContain('does NOT prove');
    expect(['NOMINAL', 'WATCH', 'DRIFT_ALERT']).toContain(evalRes.body.data.metrics.modelDriftStatus);
    expect(evalRes.body.data.metrics.falsePositiveRatePct).toBe(0);
    expect(evalRes.body.data.metrics.falseNegativeRatePct).toBe(0);

    // Fail-closed commercial provider activation must return HTTP 412 + PROVIDER_NOT_AUTHORIZED
    const actRes = await request(app)
      .post('/api/v1/admin/providers/activate/nse-bse-official-vendor')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(actRes.status).toBe(412);
    expect(actRes.body.error.code).toBe('PROVIDER_NOT_AUTHORIZED');

    // Legal & Market-data readiness matrices
    const legal = await request(app).get('/api/v1/compliance/legal-matrix');
    expect(legal.status).toBe(200);
    expect(legal.body.data.regulatoryCertificationClaimed).toBe(false);
    expect(legal.body.data.realMoneyBrokerExecutionDisabled).toBe(true);
    expect(legal.body.data.paymentCollectionDisabled).toBe(true);
    expect(legal.body.data.blockingItemsCount).toBeGreaterThanOrEqual(7);

    const licensing = await request(app).get('/api/v1/markets/licensing-matrix');
    expect(licensing.status).toBe(200);
    expect(licensing.body.data.failClosedHttpStatus).toBe(412);
    expect(licensing.body.data.failClosedErrorCode).toBe('PROVIDER_NOT_AUTHORIZED');
    expect(licensing.body.data.commercialLicenseObtained).toBe(false);
  });
});
