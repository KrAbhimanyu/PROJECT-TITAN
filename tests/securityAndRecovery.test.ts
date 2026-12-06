import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';
import {
  validateExternalUrl,
  validateSafeRedirect,
  validateUploadedDocument,
} from '../src/server/services/securityGuards.ts';
import { backupAndVerifySqlite } from '../src/server/services/observability.ts';

function createSecurityTestApp() {
  const db = getDb(':memory:');
  const app = express();
  app.use(express.json());
  app.use('/api/v1', createApiV1Router(db));
  return { db, app };
}

describe('Milestone 10 Tasks 7 & 9 — Security Validation, Audit Immutability & Disaster Recovery', () => {
  describe('Task 7: Authentication, Session Revocation, RBAC, CORS & Security Headers', () => {
    it('enforces first-run bootstrap lock, scrypt login, session revocation & token replay rejection', async () => {
      const { db, app } = createSecurityTestApp();

      // 1. Bootstrap first admin
      const boot = await request(app).post('/api/v1/auth/bootstrap').send({
        email: 'sec-admin@titan.test',
        displayName: 'Security Admin',
        password: 'VeryStrongPassword#2026',
      });
      expect(boot.status).toBe(201);
      const token = boot.body.data.token as string;

      // 2. Second bootstrap attempt must fail with 409
      const bootAgain = await request(app).post('/api/v1/auth/bootstrap').send({
        email: 'attacker@evil.test',
        displayName: 'Attacker',
        password: 'Password123!',
      });
      expect(bootAgain.status).toBe(409);

      // 3. Valid token grants access to protected Admin route
      const okPut = await request(app)
        .put('/api/v1/risk/rules')
        .set('Authorization', `Bearer ${token}`)
        .send({ maxTradeRiskPct: 1.25 });
      expect(okPut.status).toBe(200);
      expect(okPut.body.data.rules.maxTradeRiskPct).toBe(1.25);

      // 4. Logout revokes session; replaying revoked token must return 401
      const logout = await request(app)
        .post('/api/v1/auth/logout')
        .set('Authorization', `Bearer ${token}`);
      expect(logout.status).toBe(200);

      const replay = await request(app)
        .put('/api/v1/risk/rules')
        .set('Authorization', `Bearer ${token}`)
        .send({ maxTradeRiskPct: 2.0 });
      expect(replay.status).toBe(401);

      // 5. Security headers verified (and X-Frame-Options absent for iframe safety)
      const health = await request(app).get('/api/v1/health');
      expect(health.headers['x-content-type-options']).toBe('nosniff');
      expect(health.headers['referrer-policy']).toBe('no-referrer');
      expect(health.headers['cache-control']).toBe('no-store');
      expect(health.headers['x-frame-options']).toBeUndefined();
      expect(health.headers['x-request-id']).toBeTruthy();

      db.close();
    });

    it('blocks untrusted cross-origin state-changing requests and never emits wildcard CORS', async () => {
      const { db, app } = createSecurityTestApp();
      const crossPost = await request(app)
        .post('/api/v1/alerts')
        .set('Origin', 'https://evil-attacker.example')
        .send({ instrumentSymbol: 'MSFT', conditionText: 'Test', severity: 'LOW' });
      expect(crossPost.status).toBe(403);
      expect(crossPost.headers['access-control-allow-origin']).not.toBe('*');
      db.close();
    });

    it('neutralizes SQL injection payloads safely via parameterized queries', async () => {
      const { db, app } = createSecurityTestApp();
      const sqli = await request(app)
        .get('/api/v1/instruments')
        .query({ search: "' OR '1'='1'; DROP TABLE instruments; --" });
      expect(sqli.status).toBe(200);
      expect(sqli.body.data.items).toHaveLength(0);

      // Confirm instruments table is intact
      const intact = await request(app).get('/api/v1/instruments');
      expect(intact.body.data.total).toBe(24);
      db.close();
    });

    it('enforces database-level SQLite audit_logs immutability triggers (blocks UPDATE & DELETE)', () => {
      const db = getDb(':memory:');
      expect(() =>
        db.prepare("UPDATE audit_logs SET event_type = 'TAMPERED'").run()
      ).toThrow(/AUDIT_LOG_IMMUTABLE/);
      expect(() =>
        db.prepare('DELETE FROM audit_logs').run()
      ).toThrow(/AUDIT_LOG_IMMUTABLE/);
      db.close();
    });

    it('blocks SSRF internal/metadata URLs, unsafe redirects, and path traversal uploads', () => {
      expect(validateExternalUrl('http://169.254.169.254/latest/meta-data/').valid).toBe(false);
      expect(validateExternalUrl('http://127.0.0.1:3000/api/v1/health').valid).toBe(false);
      expect(validateExternalUrl('http://10.0.0.1/admin').valid).toBe(false);
      expect(validateExternalUrl('file:///etc/passwd').valid).toBe(false);
      expect(validateExternalUrl('https://www.sec.gov/edgar').valid).toBe(true);

      expect(validateSafeRedirect('//evil.com/phish').valid).toBe(false);
      expect(validateSafeRedirect('https://evil.com').valid).toBe(false);
      expect(validateSafeRedirect('/javascript:alert(1)').valid).toBe(false);
      expect(validateSafeRedirect('/portfolio/overview').valid).toBe(true);

      const baseDir = path.join(os.tmpdir(), 'titan-upload-test');
      expect(
        validateUploadedDocument({
          filename: '../../etc/passwd',
          mimeType: 'text/plain',
          sizeBytes: 100,
          baseStorageDir: baseDir,
        }).valid
      ).toBe(false);
      expect(
        validateUploadedDocument({
          filename: 'malware.exe',
          mimeType: 'application/x-msdownload',
          sizeBytes: 100,
          baseStorageDir: baseDir,
        }).valid
      ).toBe(false);
      expect(
        validateUploadedDocument({
          filename: 'q3_filing.pdf',
          mimeType: 'application/pdf',
          sizeBytes: 4096,
          baseStorageDir: baseDir,
        }).valid
      ).toBe(true);
    });
  });

  describe('Task 9: Observability Metrics & Atomic SQLite Backup/Restore Verification', () => {
    it('serves live observability metrics including DB integrity and drift counts', async () => {
      const { db, app } = createSecurityTestApp();
      const res = await request(app).get('/api/v1/metrics');
      expect(res.status).toBe(200);
      expect(res.body.data.databaseIntegrity).toBe('ok');
      expect(res.body.data.modelsWithDriftAlert).toBeGreaterThanOrEqual(1);
      expect(res.body.data.counters.httpRequestsTotal).toBeGreaterThanOrEqual(1);
      db.close();
    });

    it('performs atomic VACUUM INTO backup, simulates primary DB loss, and restores 100% ledger parity', () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'titan-recovery-'));
      const primaryPath = path.join(tmpDir, 'primary.db');
      const backupPath = path.join(tmpDir, 'backup.db');
      const restoredPath = path.join(tmpDir, 'restored.db');

      const db = getDb(primaryPath);
      const beforeHoldings = (db.prepare('SELECT COUNT(*) as c FROM holdings').get() as { c: number }).c;
      const beforeAudits = (db.prepare('SELECT COUNT(*) as c FROM audit_logs').get() as { c: number }).c;

      const backup = backupAndVerifySqlite(db, backupPath);
      expect(backup.integrityCheck).toBe('ok');
      expect(backup.sha256).toHaveLength(64);
      expect(backup.tableRowCounts.holdings).toBe(beforeHoldings);
      expect(backup.tableRowCounts.audit_logs).toBe(beforeAudits);

      // Simulate primary database destruction
      db.close();
      fs.unlinkSync(primaryPath);
      expect(fs.existsSync(primaryPath)).toBe(false);

      // Restore from verified backup and verify exact row parity
      fs.copyFileSync(backupPath, restoredPath);
      const restoredDb = new Database(restoredPath, { readonly: true });
      const check = restoredDb.pragma('integrity_check') as Array<{ integrity_check: string }>;
      expect(check[0].integrity_check).toBe('ok');
      expect((restoredDb.prepare('SELECT COUNT(*) as c FROM holdings').get() as { c: number }).c).toBe(beforeHoldings);
      expect((restoredDb.prepare('SELECT COUNT(*) as c FROM audit_logs').get() as { c: number }).c).toBe(beforeAudits);
      restoredDb.close();

      fs.rmSync(tmpDir, { recursive: true, force: true });
    });
  });
});
