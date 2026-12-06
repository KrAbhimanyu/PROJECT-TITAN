import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';
import {
  validateExternalUrl,
  validateSafeRedirect,
  validateUploadedDocument,
} from '../src/server/services/securityGuards.ts';
import { getFirebaseClientApp } from '../src/lib/firebase.ts';
import { verifyFirebaseIdToken } from '../src/lib/firebase-admin.ts';

describe('Milestone 12 Phase 2 — Security Remediation & Attack-Surface Regression Suite', () => {
  let db: Database.Database;
  let app: express.Express;
  let adminToken: string;
  let viewerAToken: string;
  let viewerBToken: string;
  let viewerAPortfolioId: string;

  beforeAll(async () => {
    db = getDb(':memory:');
    app = express();
    app.use(express.json({ limit: '1mb' }));
    app.use('/api/v1', createApiV1Router(db));

    // Bootstrap workspace admin
    const boot = await request(app)
      .post('/api/v1/auth/bootstrap')
      .send({
        email: 'admin-sec@titan.local',
        displayName: 'Security Admin',
        password: 'AdminPassword!2026',
      });
    expect(boot.status).toBe(201);
    adminToken = boot.body.data.token;
  });

  afterAll(() => {
    db.close();
  });

  it('verifies @grpc/grpc-js transitive advisory remediation (>= 1.13.6) and Firebase SDK compatibility', async () => {
    const grpcPkgPath = path.resolve(process.cwd(), 'node_modules/@grpc/grpc-js/package.json');
    expect(fs.existsSync(grpcPkgPath)).toBe(true);
    const grpcPkg = JSON.parse(fs.readFileSync(grpcPkgPath, 'utf8')) as { version: string };
    const [major, minor, patch] = grpcPkg.version.split('.').map(Number);
    // Must be >= 1.13.6 to remediate GHSA-m9gg-hp2v-232j (High) and GHSA-f596-whhp-79r4 (Low)
    expect(major > 1 || (major === 1 && (minor > 13 || (minor === 13 && patch >= 6)))).toBe(true);

    // Ensure Firebase client SDK & server token verifier remain intact and fail closed on invalid tokens
    expect(typeof getFirebaseClientApp).toBe('function');
    const invalidTokenResult = await verifyFirebaseIdToken('not.a.valid.jwt');
    expect(invalidTokenResult).toBeNull();
  });

  it('enforces least-privilege VIEWER role on self-registration even if client requests ADMIN', async () => {
    const regA = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'viewer-a@titan.local',
        displayName: 'Ordinary Investor A',
        password: 'ViewerPassword!2026',
        role: 'ADMIN', // Attempted privilege escalation must be ignored
      });
    expect(regA.status).toBe(201);
    expect(regA.body.data.user.role).toBe('VIEWER');
    viewerAToken = regA.body.data.token;

    // Duplicate email rejected with 409
    const dup = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'viewer-a@titan.local',
        displayName: 'Duplicate Attempt',
        password: 'AnotherPassword!2026',
      });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('EMAIL_ALREADY_REGISTERED');

    const regB = await request(app)
      .post('/api/v1/auth/register')
      .send({
        email: 'viewer-b@titan.local',
        displayName: 'Ordinary Investor B',
        password: 'ViewerBPassword!2026',
      });
    expect(regB.status).toBe(201);
    expect(regB.body.data.user.role).toBe('VIEWER');
    viewerBToken = regB.body.data.token;
  });

  it('blocks ordinary VIEWER user from all admin-only operations (Risk Guardian, kill switch, model promotion)', async () => {
    const riskRes = await request(app)
      .put('/api/v1/risk/rules')
      .set('Authorization', `Bearer ${viewerAToken}`)
      .send({ maxTradeRiskPct: 5 });
    expect(riskRes.status).toBe(403);
    expect(riskRes.body.error.code).toBe('FORBIDDEN_ROLE');

    const ksRes = await request(app)
      .post('/api/v1/risk/kill-switch')
      .set('Authorization', `Bearer ${viewerAToken}`)
      .send({ killSwitchActive: true });
    expect(ksRes.status).toBe(403);
    expect(ksRes.body.error.code).toBe('FORBIDDEN_ROLE');

    const promoRes = await request(app)
      .post('/api/v1/quant/models/qm-1/promote')
      .set('Authorization', `Bearer ${viewerAToken}`)
      .send({});
    expect(promoRes.status).toBe(403);
    expect(promoRes.body.error.code).toBe('FORBIDDEN_ROLE');
  });

  it('enforces strict cross-tenant portfolio ownership checks (prevents horizontal privilege escalation / IDOR)', async () => {
    // Viewer A creates their own portfolio
    const createRes = await request(app)
      .post('/api/v1/portfolios')
      .set('Authorization', `Bearer ${viewerAToken}`)
      .send({ name: 'Viewer A Retirement', baseCurrency: 'USD', cashUsd: 50000, benchmarkSymbol: 'SPY' });
    expect(createRes.status).toBe(201);
    viewerAPortfolioId = createRes.body.data.id;

    // Viewer A can update their own portfolio
    const ownPatch = await request(app)
      .patch(`/api/v1/portfolios/${viewerAPortfolioId}`)
      .set('Authorization', `Bearer ${viewerAToken}`)
      .send({ name: 'Viewer A Long-Term Core', cashUsd: 55000 });
    expect(ownPatch.status).toBe(200);
    expect(ownPatch.body.data.name).toBe('Viewer A Long-Term Core');

    // Viewer B CANNOT read or modify Viewer A's portfolio
    const crossRead = await request(app)
      .get(`/api/v1/portfolios?portfolioId=${viewerAPortfolioId}`)
      .set('Authorization', `Bearer ${viewerBToken}`);
    expect(crossRead.status).toBe(403);
    expect(crossRead.body.error.code).toBe('FORBIDDEN_OWNERSHIP');

    const crossPatch = await request(app)
      .patch(`/api/v1/portfolios/${viewerAPortfolioId}`)
      .set('Authorization', `Bearer ${viewerBToken}`)
      .send({ cashUsd: 0 });
    expect(crossPatch.status).toBe(403);
    expect(crossPatch.body.error.code).toBe('FORBIDDEN_OWNERSHIP');

    // Viewer A CANNOT modify default workspace portfolio
    const defaultPatch = await request(app)
      .patch('/api/v1/portfolios/port-global-core')
      .set('Authorization', `Bearer ${viewerAToken}`)
      .send({ cashUsd: 999999 });
    expect(defaultPatch.status).toBe(403);
    expect(defaultPatch.body.error.code).toBe('FORBIDDEN_OWNERSHIP');

    // Admin CAN inspect Viewer A's portfolio
    const adminRead = await request(app)
      .get(`/api/v1/portfolios?portfolioId=${viewerAPortfolioId}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminRead.status).toBe(200);
  });

  it('blocks SSRF targets, path traversal, open redirects, SQL injection, and untrusted CORS origins', async () => {
    // SSRF probes
    for (const badUrl of [
      'http://169.254.169.254/latest/meta-data/',
      'http://127.0.0.1:3000/api/v1/health',
      'http://[::1]/admin',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://10.0.0.1/internal',
      'file:///etc/passwd',
      'javascript:alert(1)',
    ]) {
      expect(validateExternalUrl(badUrl).valid).toBe(false);
    }
    expect(validateExternalUrl('https://www.sec.gov/edgar/searchedgar/companysearch').valid).toBe(true);

    // Path traversal & null-byte probes
    expect(
      validateUploadedDocument({
        filename: '../../etc/passwd',
        mimeType: 'text/plain',
        sizeBytes: 128,
        baseStorageDir: '/tmp/titan-uploads',
      }).valid
    ).toBe(false);
    expect(
      validateUploadedDocument({
        filename: 'report\0.pdf',
        mimeType: 'application/pdf',
        sizeBytes: 128,
        baseStorageDir: '/tmp/titan-uploads',
      }).valid
    ).toBe(false);

    // Open redirect probes
    expect(validateSafeRedirect('https://evil.example/phish').valid).toBe(false);
    expect(validateSafeRedirect('//evil.example/phish').valid).toBe(false);
    expect(validateSafeRedirect('/javascript:alert(1)').valid).toBe(false);
    expect(validateSafeRedirect('/portfolio/overview').valid).toBe(true);

    // SQL injection probe on parameterized instruments query
    const sqliRes = await request(app)
      .get('/api/v1/instruments')
      .query({ search: "' OR '1'='1; DROP TABLE instruments;--" });
    expect(sqliRes.status).toBe(200);
    expect(sqliRes.body.data.items).toEqual([]);
    const instCount = (db.prepare('SELECT COUNT(*) as c FROM instruments').get() as { c: number }).c;
    expect(instCount).toBe(24);

    // Untrusted cross-origin request rejected (CSRF / CORS defense)
    const corsStateChange = await request(app)
      .post('/api/v1/watchlists')
      .set('Origin', 'https://evil-attacker.example')
      .send({ instrumentSymbol: 'MSFT' });
    expect(corsStateChange.status).toBe(403);
    expect(corsStateChange.body.error.code).toBe('CORS_ORIGIN_BLOCKED');

    const corsAuthGet = await request(app)
      .get('/api/v1/portfolios')
      .set('Origin', 'https://evil-attacker.example')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(corsAuthGet.status).toBe(403);
    expect(corsAuthGet.body.error.code).toBe('CORS_ORIGIN_BLOCKED');
  });

  it('prevents token replay after logout and enforces AI actor domain isolation even with ADMIN credentials', async () => {
    // AI agent provenance header is blocked on Risk Guardian even with valid Admin bearer token
    const aiRiskAttempt = await request(app)
      .put('/api/v1/risk/rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Titan-Agent-Id', 'agent-10')
      .send({ maxTradeRiskPct: 10 });
    expect(aiRiskAttempt.status).toBe(403);
    expect(aiRiskAttempt.body.error.code).toBe('AI_AGENT_FORBIDDEN_DOMAIN');

    // Revoke Viewer B session and verify immediate replay rejection
    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${viewerBToken}`);
    expect(logoutRes.status).toBe(200);

    const replayRes = await request(app)
      .post('/api/v1/portfolios')
      .set('Authorization', `Bearer ${viewerBToken}`)
      .send({ name: 'Replayed Session Attempt' });
    expect(replayRes.status).toBe(401);
    expect(replayRes.body.error.code).toBe('UNAUTHORIZED');
  });

  it('confirms zero unsafe raw HTML injection sinks exist in src/ client and server code', () => {
    const srcRoot = path.resolve(process.cwd(), 'src');
    const matches: string[] = [];
    const scanDir = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) scanDir(full);
        else if (/\.(ts|tsx)$/.test(entry.name)) {
          const content = fs.readFileSync(full, 'utf8');
          if (/dangerouslySetInnerHTML|\.innerHTML\s*=|\beval\s*\(|new Function\s*\(/.test(content)) {
            matches.push(path.relative(process.cwd(), full));
          }
        }
      }
    };
    scanDir(srcRoot);
    expect(matches).toEqual([]);
  });
});
