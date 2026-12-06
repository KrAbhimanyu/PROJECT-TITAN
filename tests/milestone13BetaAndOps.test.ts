import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';
import {
  recordAuthFailure,
  resetAuthFailureCounterForTests,
} from '../src/server/services/auth.ts';
import {
  createVerifiedLogicalBackup,
  evaluateOperationalAlerts,
} from '../src/server/services/opsAlerting.ts';

describe('Milestone 13 — Controlled Global Web Beta, RBAC, User Lifecycle & Operational Alerting', () => {
  let db: Database.Database;
  let app: express.Express;
  let adminToken: string;

  beforeAll(async () => {
    delete process.env.TITAN_ADMIN_PASSCODE;
    resetAuthFailureCounterForTests();
    db = getDb(':memory:');
    app = express();
    app.use(express.json());
    app.use('/api/v1', createApiV1Router(db));

    const boot = await request(app).post('/api/v1/auth/bootstrap').send({
      email: 'ops-admin@titan.test',
      displayName: 'Beta Ops Admin',
      password: 'AdminPassword123!',
    });
    expect(boot.status).toBe(201);
    adminToken = boot.body.data.token;
  });

  afterAll(() => {
    db.close();
  });

  it('enforces invite-only beta controls, email binding, least-privilege roles, and single-use redemption', async () => {
    // Switch beta to INVITE_ONLY
    const cfgRes = await request(app)
      .patch('/api/v1/admin/beta/config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ registrationMode: 'INVITE_ONLY', maxBetaUsers: 50 });
    expect(cfgRes.status).toBe(200);
    expect(cfgRes.body.data.registrationMode).toBe('INVITE_ONLY');

    // Registration without invite code must fail closed (403)
    const noInvite = await request(app).post('/api/v1/auth/register').send({
      email: 'uninvited@titan.test',
      displayName: 'Uninvited User',
      password: 'Password123!',
    });
    expect(noInvite.status).toBe(403);
    expect(noInvite.body.error.code).toBe('BETA_INVITE_REQUIRED');

    // Create email-bound ANALYST invitation
    const invRes = await request(app)
      .post('/api/v1/admin/beta/invitations')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email: 'analyst-beta@titan.test', assignedRole: 'ANALYST', expiresInDays: 7 });
    expect(invRes.status).toBe(201);
    const inviteCode = invRes.body.data.code as string;

    // Wrong email using bound invite must fail
    const wrongEmail = await request(app).post('/api/v1/auth/register').send({
      email: 'wrong@titan.test',
      displayName: 'Wrong Email',
      password: 'Password123!',
      inviteCode,
    });
    expect(wrongEmail.status).toBe(403);
    expect(wrongEmail.body.error.code).toBe('INVITE_EMAIL_MISMATCH');

    // Correct email succeeds and gets ANALYST (never ADMIN even if client injects role: ADMIN)
    const okReg = await request(app).post('/api/v1/auth/register').send({
      email: 'analyst-beta@titan.test',
      displayName: 'Beta Analyst',
      password: 'Password123!',
      inviteCode,
      acceptConsent: true,
      role: 'ADMIN',
    });
    expect(okReg.status).toBe(201);
    expect(okReg.body.data.user.role).toBe('ANALYST');

    // Reusing redeemed invite code must fail
    const reuse = await request(app).post('/api/v1/auth/register').send({
      email: 'second@titan.test',
      displayName: 'Second User',
      password: 'Password123!',
      inviteCode,
    });
    expect(reuse.status).toBe(403);
    expect(reuse.body.error.code).toBe('INVALID_OR_EXPIRED_INVITE');

    // Restore OPEN mode for remaining tests
    await request(app)
      .patch('/api/v1/admin/beta/config')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ registrationMode: 'OPEN' });
  });

  it('rotates session tokens on refresh, enforces suspension immediately, and blocks non-admins from beta ops', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'lifecycle@titan.test',
      displayName: 'Lifecycle User',
      password: 'Password123!',
      acceptConsent: true,
    });
    expect(reg.status).toBe(201);
    const initialToken = reg.body.data.token as string;
    const userId = reg.body.data.user.id as string;

    // Non-admin blocked from admin beta overview & operational alerts
    const blockedAdmin = await request(app)
      .get('/api/v1/admin/beta/overview')
      .set('Authorization', `Bearer ${initialToken}`);
    expect(blockedAdmin.status).toBe(403);

    const blockedOps = await request(app)
      .get('/api/v1/ops/alerts')
      .set('Authorization', `Bearer ${initialToken}`);
    expect(blockedOps.status).toBe(403);

    // Refresh session rotates token and invalidates old token
    const refreshed = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Authorization', `Bearer ${initialToken}`);
    expect(refreshed.status).toBe(200);
    const rotatedToken = refreshed.body.data.token as string;
    expect(rotatedToken).not.toBe(initialToken);

    const oldTokenCheck = await request(app)
      .get('/api/v1/account/profile')
      .set('Authorization', `Bearer ${initialToken}`);
    expect(oldTokenCheck.status).toBe(401);

    // Profile, consent update, feedback, and portable export work on rotated token
    const profRes = await request(app)
      .patch('/api/v1/account/profile')
      .set('Authorization', `Bearer ${rotatedToken}`)
      .send({ displayName: 'Lifecycle Updated', acceptConsent: true });
    expect(profRes.status).toBe(200);
    expect(profRes.body.data.profile.displayName).toBe('Lifecycle Updated');
    expect(profRes.body.data.profile.consentAcceptedAtUtc).toBeTruthy();

    const fbRes = await request(app)
      .post('/api/v1/feedback')
      .set('Authorization', `Bearer ${rotatedToken}`)
      .send({
        category: 'DATA_QUALITY',
        severity: 'MEDIUM',
        title: 'Check BSE holiday alignment',
        description: 'Ensure BSE holiday calendar matches NSE schedule in overview.',
      });
    expect(fbRes.status).toBe(201);

    const exportRes = await request(app)
      .get('/api/v1/account/export')
      .set('Authorization', `Bearer ${rotatedToken}`);
    expect(exportRes.status).toBe(200);
    expect(exportRes.body.data.profile.email).toBe('lifecycle@titan.test');
    expect(JSON.stringify(exportRes.body.data)).not.toContain('password_hash');

    // Admin suspends user -> active token invalidated immediately & login blocked
    const suspendRes = await request(app)
      .patch(`/api/v1/admin/beta/users/${userId}/status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'SUSPENDED', reason: 'Beta access revoked for testing' });
    expect(suspendRes.status).toBe(200);
    expect(suspendRes.body.data.status).toBe('SUSPENDED');

    const suspendedProfile = await request(app)
      .get('/api/v1/account/profile')
      .set('Authorization', `Bearer ${rotatedToken}`);
    expect(suspendedProfile.status).toBe(401);

    const suspendedLogin = await request(app).post('/api/v1/auth/login').send({
      email: 'lifecycle@titan.test',
      password: 'Password123!',
    });
    expect(suspendedLogin.status).toBe(403);
    expect(suspendedLogin.body.error.code).toBe('ACCOUNT_INACTIVE');
  });

  it('supports user self-deletion request while preserving immutable audit logs', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'delete-me@titan.test',
      displayName: 'Delete Requester',
      password: 'Password123!',
    });
    expect(reg.status).toBe(201);
    const token = reg.body.data.token as string;
    const userId = reg.body.data.user.id as string;

    const delRes = await request(app)
      .post('/api/v1/account/delete-request')
      .set('Authorization', `Bearer ${token}`)
      .send({ reason: 'Closing beta account' });
    expect(delRes.status).toBe(200);
    expect(delRes.body.data.status).toBe('DELETION_REQUESTED');

    // Immutable audit log must still contain ACCOUNT_DELETION_REQUESTED for this user
    const auditRow = db
      .prepare("SELECT event_type FROM audit_logs WHERE entity_id = ? AND event_type = 'ACCOUNT_DELETION_REQUESTED'")
      .get(userId) as { event_type: string } | undefined;
    expect(auditRow?.event_type).toBe('ACCOUNT_DELETION_REQUESTED');
  });

  it('blocks enabling safety-locked live broker/feed feature flags and blocks AI actor on admin beta ops', async () => {
    const blockedFlag = await request(app)
      .put('/api/v1/admin/beta/feature-flags/live_broker_execution')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ enabled: true, rolloutStage: 'GA' });
    expect(blockedFlag.status).toBe(403);
    expect(blockedFlag.body.error.code).toBe('BLOCKED_BY_SAFETY_POLICY');

    const safeFlag = await request(app)
      .put('/api/v1/admin/beta/feature-flags/portfolio_digital_twin')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ enabled: true, rolloutStage: 'BETA' });
    expect(safeFlag.status).toBe(200);
    expect(safeFlag.body.data.enabled).toBe(true);

    // AI actor header must be blocked even with admin token
    const aiBlocked = await request(app)
      .get('/api/v1/admin/beta/overview')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Titan-Actor-Type', 'AI_AGENT');
    expect(aiBlocked.status).toBe(403);
  });

  it('evaluates actionable operational alerts, detects auth-failure spikes without PII leaks, and verifies SHA-256 backups', async () => {
    // Public service status endpoint is safe and operational
    const statusRes = await request(app).get('/api/v1/ops/status');
    expect(statusRes.status).toBe(200);
    expect(statusRes.body.data.overallStatus).toBe('OPERATIONAL');
    expect(statusRes.body.data.components.some((c: any) => c.status === 'LOCKED_SAFETY_POLICY')).toBe(true);

    // Simulate repeated auth failures
    resetAuthFailureCounterForTests();
    for (let i = 0; i < 6; i++) {
      recordAuthFailure();
    }

    const alertsEval = evaluateOperationalAlerts(db, { authFailureWarnThreshold: 5, authFailureCriticalThreshold: 15 });
    expect(alertsEval.alerts.some((a) => a.category === 'AUTHENTICATION' && a.severity === 'WARNING')).toBe(true);
    // Must never leak emails, passwords, or secrets in alert payloads
    const serialized = JSON.stringify(alertsEval.alerts);
    expect(serialized).not.toContain('ops-admin@titan.test');
    expect(serialized).not.toContain('AdminPassword123!');

    // Verify SHA-256 checksummed logical backup & integrity check
    const tmpBackupDir = path.join(os.tmpdir(), `titan-m13-bak-${Date.now()}`);
    try {
      const backup = createVerifiedLogicalBackup(db, tmpBackupDir);
      expect(fs.existsSync(backup.filePath)).toBe(true);
      const raw = fs.readFileSync(backup.filePath, 'utf8');
      const recomputedHash = crypto.createHash('sha256').update(raw).digest('hex');
      expect(recomputedHash).toBe(backup.sha256);
      expect(backup.tableCounts.portfolios).toBeGreaterThanOrEqual(1);
    } finally {
      fs.rmSync(tmpBackupDir, { recursive: true, force: true });
      resetAuthFailureCounterForTests();
    }
  });
});
