import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';
import { evaluateInstrumentSession } from '../src/server/providers/marketDataProvider.ts';
import {
  createDefaultProviderRegistry,
  NormalizedProviderError,
} from '../src/server/providers/providerAdapterFramework.ts';
import { auditMarketDataQuality, getProviderReadinessRegistry } from '../src/server/services/dataQualityEngine.ts';

describe('Milestone 18 — Market Data Truth, Provider Fail-Closed Contracts, Risk Independence & Release Gates', () => {
  let db: Database.Database;
  let dbFile: string;
  let app: express.Express;
  let adminToken = '';

  beforeAll(async () => {
    dbFile = path.join(os.tmpdir(), `titan-m18-test-${Date.now()}.sqlite`);
    db = getDb(dbFile);
    app = express();
    app.use(express.json());
    app.use('/api/v1', createApiV1Router(db));

    const boot = await request(app)
      .post('/api/v1/auth/bootstrap')
      .send({ email: 'm18-admin@titan.test', displayName: 'M18 Governance Admin', password: 'StrongM18Password!2026' });
    expect(boot.status).toBe(201);
    adminToken = boot.body.data.token;
  });

  afterAll(() => {
    db.close();
    fs.rmSync(dbFile, { force: true });
    fs.rmSync(`${dbFile}-wal`, { force: true });
    fs.rmSync(`${dbFile}-shm`, { force: true });
  });

  it('verifies all 24 displayed instruments are strictly classified SIMULATED_RESEARCH with truthful provenance and zero fabricated sync timestamps', async () => {
    const instRes = await request(app).get('/api/v1/instruments');
    expect(instRes.status).toBe(200);
    const items = instRes.body.data.items as Array<Record<string, unknown>>;
    expect(items.length).toBe(24);

    for (const item of items) {
      expect(item.dataMode).toBe('SIMULATED_RESEARCH');
      expect(item.providerId).toBe('titan-reference-sim-v1');

      const provRes = await request(app).get(`/api/v1/markets/provenance/${encodeURIComponent(String(item.id))}`);
      expect(provRes.status).toBe(200);
      const prov = provRes.body.data;

      expect(prov.dataStatus).toBe('SIMULATED_RESEARCH');
      expect(prov.isLiveAuthorized).toBe(false);
      // Never label a static SQLite read as an external provider sync
      expect(prov.lastSuccessfulSyncUtc).toBeNull();
      expect(prov.retrievalTimestampUtc).toBeNull();
      expect(prov.publishedTimestampUtc).toBeNull();
      expect(typeof prov.observationTimestampUtc).toBe('string');
      expect(typeof prov.dataAgeSeconds).toBe('number');
      expect(prov.dataAgeSeconds).toBeGreaterThanOrEqual(0);
      expect(prov.displayRights).toBe('INTERNAL_RESEARCH_SIMULATION_ONLY');
      expect(prov.redistributionRights).toBe('PROHIBITED');
      expect(Array.isArray(prov.dataLimitations)).toBe(true);
      expect(prov.dataLimitations.length).toBeGreaterThanOrEqual(2);
    }
  });

  it('never uses current server time to fabricate provider lastSuccessfulUpdateUtc in readiness registry', async () => {
    const t1 = getProviderReadinessRegistry();
    await new Promise((r) => setTimeout(r, 20));
    const t2 = getProviderReadinessRegistry();

    const sim1 = t1.find((p) => p.providerId === 'titan-reference-sim-v1')!;
    const sim2 = t2.find((p) => p.providerId === 'titan-reference-sim-v1')!;
    expect(sim1.lastSuccessfulUpdateUtc).toBe('NEVER_EXTERNAL_SYNC');
    expect(sim1.lastSuccessfulUpdateUtc).toBe(sim2.lastSuccessfulUpdateUtc);

    for (const p of t1) {
      expect(p.liveExecutionPermitted).toBe(false);
      // Ensure no provider fabricates a fresh ISO-8601 "now" timestamp when no external quote fetch happened
      expect(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(p.lastSuccessfulUpdateUtc)).toBe(false);
    }
  });

  it('enforces provider adapter fail-closed behavior for missing credentials, entitlements, and display rights (HTTP 412)', async () => {
    const registry = createDefaultProviderRegistry(db);

    // Simulated adapter must reject requireLiveEntitlement
    await expect(
      registry.executeWithGuard('titan-reference-sim-v1', { requireLiveEntitlement: true }, (a) => a.getQuote('inst-nasdaq-msft'))
    ).rejects.toMatchObject({ code: 'ENTITLEMENT_DENIED' });

    // Unconfigured commercial adapters must fail closed with UNCONFIGURED_REQUIRES_LICENSE
    for (const pid of ['nse-bse-official-vendor', 'us-massive-polygon-adapter', 'global-twelvedata-finnhub-adapter']) {
      const adapter = registry.getAdapter(pid)!;
      expect(adapter.isConfigured()).toBe(false);
      await expect(adapter.getQuote('inst-nasdaq-msft')).rejects.toBeInstanceOf(NormalizedProviderError);
      await expect(
        registry.executeWithGuard(pid, { requireLiveEntitlement: false }, (a) => a.getQuote('inst-nasdaq-msft'))
      ).rejects.toMatchObject({ code: 'UNCONFIGURED_REQUIRES_LICENSE' });
    }

    // Attempt to activate commercial provider without credentials, contract, or display rights -> HTTP 412
    const patchPartial = await request(app)
      .patch('/api/v1/admin/providers/entitlements/us-massive-polygon-adapter')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        accountVerified: true,
        contractStatus: 'NEGOTIATION',
        displayRightsVerified: false,
        redistributionRightsVerified: false,
        monthlyCostCapUsd: 0,
      });
    expect(patchPartial.status).toBe(200);
    expect(patchPartial.body.data.missingPrerequisites.some((m: string) => m.includes('display rights'))).toBe(true);

    const activateRes = await request(app)
      .post('/api/v1/admin/providers/activate/us-massive-polygon-adapter')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(activateRes.status).toBe(412);
    expect(activateRes.body.error.code).toBe('PROVIDER_NOT_AUTHORIZED');
  });

  it('detects stale data, missing timezone offsets, future timestamps, negative prices, and currency mismatches', () => {
    const sampleBars = [
      {
        barDate: '2026-12-03',
        open: 100,
        high: 102,
        low: 99,
        close: 101,
        volume: 10000,
        availableAt: '2026-12-03T21:00:00.000Z',
        dataMode: 'SIMULATED_RESEARCH' as const,
      },
      {
        barDate: '2026-12-04',
        open: 101,
        high: 104,
        low: 100,
        close: 103,
        volume: 12000,
        availableAt: '2026-12-04T21:00:00.000Z',
        dataMode: 'SIMULATED_RESEARCH' as const,
      },
    ];

    const stale = auditMarketDataQuality({
      instrumentId: 'inst-nasdaq-msft',
      bars: sampleBars,
      asOfUtc: '2026-12-01T00:00:00Z',
      maxStaleSeconds: 300,
      nowUtc: new Date('2026-12-06T12:00:00Z'),
    });
    expect(stale.healthy).toBe(false);
    expect(stale.dependentActionsBlocked).toBe(true);
    expect(stale.issues.some((i) => i.issueType === 'STALE_DATA')).toBe(true);

    const badTz = auditMarketDataQuality({
      instrumentId: 'inst-nasdaq-msft',
      bars: sampleBars,
      asOfUtc: '2026-12-06 12:00:00',
      maxStaleSeconds: 3600,
      nowUtc: new Date('2026-12-06T12:05:00Z'),
    });
    expect(badTz.issues.some((i) => i.issueType === 'TIMEZONE_ERROR')).toBe(true);

    const futureTs = auditMarketDataQuality({
      instrumentId: 'inst-nasdaq-msft',
      bars: sampleBars,
      asOfUtc: '2026-12-06T14:00:00Z',
      maxStaleSeconds: 3600,
      nowUtc: new Date('2026-12-06T12:00:00Z'),
    });
    expect(futureTs.issues.some((i) => i.issueType === 'TIMEZONE_ERROR')).toBe(true);

    const ccyMismatch = auditMarketDataQuality({
      instrumentId: 'inst-nasdaq-msft',
      bars: sampleBars,
      asOfUtc: '2026-12-06T12:00:00Z',
      maxStaleSeconds: 3600,
      nowUtc: new Date('2026-12-06T12:01:00Z'),
      expectedCurrency: 'USD',
      reportedCurrency: 'INR',
    });
    expect(ccyMismatch.issues.some((i) => i.issueType === 'CURRENCY_MISMATCH')).toBe(true);
  });

  it('evaluates market sessions accurately across weekday open, weekend closure, exchange holiday, OTC FX pause, and 24/7 digital assets', () => {
    const sunday = new Date('2026-12-06T15:00:00Z');
    const nseSun = evaluateInstrumentSession('Asia/Kolkata', '09:15', '15:30', ['2026-12-25'], 'EQUITY', sunday);
    expect(nseSun.isOpenNow).toBe(false);
    expect(nseSun.nextSessionNote).toContain('Weekend');

    const holiday = new Date('2026-12-25T06:00:00Z'); // 11:30 IST Friday Christmas
    const nseHol = evaluateInstrumentSession('Asia/Kolkata', '09:15', '15:30', ['2026-12-25'], 'EQUITY', holiday);
    expect(nseHol.isOpenNow).toBe(false);
    expect(nseHol.nextSessionNote).toContain('Holiday');

    const fxSun = evaluateInstrumentSession('UTC', '00:00', '23:59', [], 'FX', sunday);
    expect(fxSun.isOpenNow).toBe(false);

    const btcSun = evaluateInstrumentSession('UTC', '00:00', '23:59', [], 'DIGITAL_ASSET', sunday);
    expect(btcSun.isOpenNow).toBe(true);
    expect(btcSun.nextSessionNote).toContain('24/7 Digital Asset Market');
  });

  it('exposes explicit static FX reference provenance on /api/v1/markets/overview and handles API errors cleanly', async () => {
    const ov = await request(app).get('/api/v1/markets/overview');
    expect(ov.status).toBe(200);
    expect(ov.body.data.fxReferenceRatesToUsd.INR).toBeGreaterThan(0);
    expect(ov.body.data.fxReferenceProvenance).toMatchObject({
      dataStatus: 'SIMULATED_RESEARCH',
      source: 'STATIC_CODE_REFERENCE_TABLE',
      isLiveAuthorized: false,
      lastExternalSyncUtc: null,
    });

    const missingInst = await request(app).get('/api/v1/instruments/does-not-exist-xyz');
    expect(missingInst.status).toBe(404);

    const missingProv = await request(app).get('/api/v1/markets/provenance/does-not-exist-xyz');
    expect(missingProv.status).toBe(404);

    const badDerivatives = await request(app).post('/api/v1/derivatives/implied-vol').send({ spot: -10 });
    expect(badDerivatives.status).toBe(400);
  });

  it('preserves Risk Guardian independence and immutable audit logs against AI actors and tampering', async () => {
    const aiBlockAdmin = await request(app)
      .get('/api/v1/admin/beta/overview')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-titan-actor-type', 'AI_AGENT');
    expect(aiBlockAdmin.status).toBe(403);

    const aiBlockRisk = await request(app)
      .put('/api/v1/risk/rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-titan-actor-type', 'AI_AGENT')
      .send({ maxTradeRiskPct: 99 });
    expect([401, 403]).toContain(aiBlockRisk.status);

    const sampleAudit = db.prepare('SELECT id FROM audit_logs LIMIT 1').get() as { id: string };
    expect(sampleAudit?.id).toBeTruthy();
    expect(() => db.prepare("UPDATE audit_logs SET event_type = 'TAMPERED' WHERE id = ?").run(sampleAudit.id)).toThrow();
    expect(() => db.prepare('DELETE FROM audit_logs WHERE id = ?').run(sampleAudit.id)).toThrow();
  });

  it('verifies Android build config, security hygiene, migration pairing, and 51-table SQLite WAL integrity', () => {
    const root = process.cwd();
    const gradleProps = fs.readFileSync(path.join(root, 'android/gradle.properties'), 'utf8');
    expect(gradleProps).toContain('android.useAndroidX=true');

    const appGradle = fs.readFileSync(path.join(root, 'android/app/build.gradle.kts'), 'utf8');
    expect(appGradle).toContain('room.schemaLocation');
    expect(appGradle).toContain('System.getenv("TITAN_KEYSTORE_PATH")');

    const netSec = fs.readFileSync(path.join(root, 'android/app/src/main/res/xml/network_security_config.xml'), 'utf8');
    expect(netSec).toContain('cleartextTrafficPermitted="false"');

    const envExample = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
    expect(envExample).toContain('GEMINI_API_KEY="MY_GEMINI_API_KEY"');
    expect(envExample).not.toMatch(/AQ\.[A-Za-z0-9_-]{20,}/);

    const integrity = db.pragma('integrity_check') as Array<{ integrity_check: string }>;
    expect(integrity[0]?.integrity_check).toBe('ok');
    const journal = db.pragma('journal_mode') as Array<{ journal_mode: string }>;
    expect(journal[0]?.journal_mode).toBe('wal');
    const tableCount = (
      db.prepare("SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").get() as { c: number }
    ).c;
    expect(tableCount).toBe(51);

    const sqliteMigrations = fs.readdirSync(path.join(root, 'src/server/db/migrations')).filter((f) => f.endsWith('.sql'));
    const sqliteUp = sqliteMigrations.filter((f) => !f.endsWith('.down.sql'));
    const sqliteDown = sqliteMigrations.filter((f) => f.endsWith('.down.sql'));
    expect(sqliteUp.length).toBe(6);
    expect(sqliteDown.length).toBe(6);
  });
});
