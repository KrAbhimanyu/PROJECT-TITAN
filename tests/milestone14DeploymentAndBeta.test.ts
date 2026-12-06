import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';

describe('Milestone 14 — Deployment Health Probes, Beta Onboarding & Privacy Analytics', () => {
  let db: Database.Database;
  let app: express.Express;
  let adminToken = '';
  let viewerAToken = '';
  let viewerBToken = '';

  beforeAll(async () => {
    db = getDb(':memory:');
    app = express();
    app.use(express.json());
    app.use('/api/v1', createApiV1Router(db));

    const boot = await request(app).post('/api/v1/auth/bootstrap').send({
      email: 'm14-admin@titan.test',
      displayName: 'M14 Admin',
      password: 'AdminPassword123!',
    });
    expect(boot.status).toBe(201);
    adminToken = boot.body.data.token;

    const regA = await request(app).post('/api/v1/auth/register').send({
      email: 'beta-a@titan.test',
      displayName: 'Beta User A',
      password: 'UserPassword123!',
    });
    expect(regA.status).toBe(201);
    viewerAToken = regA.body.data.token;

    const regB = await request(app).post('/api/v1/auth/register').send({
      email: 'beta-b@titan.test',
      displayName: 'Beta User B',
      password: 'UserPassword123!',
    });
    expect(regB.status).toBe(201);
    viewerBToken = regB.body.data.token;
  });

  afterAll(() => {
    db.close();
  });

  it('exposes liveness, readiness, and build metadata without leaking secrets or connection strings', async () => {
    const live = await request(app).get('/api/v1/health/live');
    expect(live.status).toBe(200);
    expect(live.body.data.status).toBe('ALIVE');
    expect(live.body.data.environment).toBe('test');

    const ready = await request(app).get('/api/v1/health/ready');
    expect(ready.status).toBe(200);
    expect(['READY', 'DEGRADED']).toContain(ready.body.data.status);
    expect(ready.body.data.checks.databaseSqlite.status).toBe('PASS');
    expect(ready.body.data.checks.marketDataProviders.status).toBe('PASS');
    expect(ready.body.data.checks.authentication.status).toBe('PASS');

    const serialized = JSON.stringify(ready.body);
    expect(serialized).not.toMatch(/postgres:\/\//i);
    expect(serialized).not.toMatch(/AIza[0-9A-Za-z_-]{20,}/);

    const build = await request(app).get('/api/v1/health/build');
    expect(build.status).toBe(200);
    expect(build.body.data.liveBrokerExecutionLocked).toBe(true);
    expect(build.body.data.unlicensedFeedsBlocked).toBe(true);

    // Deployment profile requires ADMIN role
    const deniedProfile = await request(app)
      .get('/api/v1/ops/deployment-profile')
      .set('Authorization', `Bearer ${viewerAToken}`);
    expect(deniedProfile.status).toBe(403);

    const adminProfile = await request(app)
      .get('/api/v1/ops/deployment-profile')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminProfile.status).toBe(200);
    expect(adminProfile.body.data.liveBrokerExecutionEnabled).toBe(false);
    expect(adminProfile.body.data.featureDefaults.requireApprovalForProdDeploy).toBe(true);
  });

  it('completes guided beta onboarding (markets, currencies, starter watchlist, walkthrough) and discloses feature availability', async () => {
    const initial = await request(app)
      .get('/api/v1/beta/onboarding')
      .set('Authorization', `Bearer ${viewerAToken}`);
    expect(initial.status).toBe(200);
    expect(initial.body.data.featureAvailability.length).toBeGreaterThanOrEqual(5);
    expect(initial.body.data.featureAvailability.some((f: any) => f.featureKey === 'live_broker_execution' && f.availability === 'LOCKED_REQUIRES_LICENSE')).toBe(true);

    const updated = await request(app)
      .patch('/api/v1/beta/onboarding')
      .set('Authorization', `Bearer ${viewerAToken}`)
      .send({
        preferredMarkets: ['NSE', 'NASDAQ', 'LSE'],
        preferredCurrencies: ['INR', 'USD', 'GBP'],
        initialWatchlistSymbols: ['MSFT', 'TCS.NS'],
        walkthroughCompleted: true,
      });
    expect(updated.status).toBe(200);
    expect(updated.body.data.preferredMarkets).toEqual(['NSE', 'NASDAQ', 'LSE']);
    expect(updated.body.data.watchlistInitialized).toBe(true);
    expect(updated.body.data.walkthroughCompleted).toBe(true);
    expect(updated.body.data.onboardingCompletedAtUtc).toBeTruthy();
  });

  it('supports extended beta feedback categories, enforces strict cross-user isolation, and computes privacy-conscious hashed analytics', async () => {
    const fbA = await request(app)
      .post('/api/v1/feedback')
      .set('Authorization', `Bearer ${viewerAToken}`)
      .send({
        category: 'RESEARCH_REPORT',
        severity: 'MEDIUM',
        title: 'Peer comparison clarity suggestion',
        description: 'Would love EV/EBITDA column shown alongside P/E when available from licensed filings.',
      });
    expect(fbA.status).toBe(201);

    const fbB = await request(app)
      .post('/api/v1/feedback')
      .set('Authorization', `Bearer ${viewerBToken}`)
      .send({
        category: 'PERFORMANCE',
        severity: 'LOW',
        title: 'Digital twin slider latency note',
        description: 'Stress test renders quickly and clearly labels simulated output.',
      });
    expect(fbB.status).toBe(201);

    // Cross-user isolation: User A only sees User A's feedback
    const mineA = await request(app)
      .get('/api/v1/feedback/mine')
      .set('Authorization', `Bearer ${viewerAToken}`);
    expect(mineA.status).toBe(200);
    expect(mineA.body.data.items).toHaveLength(1);
    expect(mineA.body.data.items[0].title).toBe('Peer comparison clarity suggestion');

    // Privacy-conscious aggregate analytics (ADMIN only)
    const deniedAnalytics = await request(app)
      .get('/api/v1/admin/beta/analytics')
      .set('Authorization', `Bearer ${viewerAToken}`);
    expect(deniedAnalytics.status).toBe(403);

    const analytics = await request(app)
      .get('/api/v1/admin/beta/analytics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.data.privacyGuarantee).toBe('HASHED_AGGREGATES_ONLY_ZERO_PORTFOLIO_VALUES_OR_HOLDINGS');
    expect(analytics.body.data.activeUsers.dau24h).toBeGreaterThanOrEqual(2);
    expect(analytics.body.data.onboarding.completedCount).toBeGreaterThanOrEqual(1);
    expect(analytics.body.data.engagement.feedbackSubmissions).toBeGreaterThanOrEqual(2);
    // Ensure zero private user emails or portfolio values appear in analytics output
    expect(JSON.stringify(analytics.body.data)).not.toContain('beta-a@titan.test');
    expect(JSON.stringify(analytics.body.data)).not.toContain('cashUsd');
  });
});
