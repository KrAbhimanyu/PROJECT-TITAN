import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';
import { redactSensitiveObject } from '../src/server/services/securityGuards.ts';

describe('Milestone 14 — Commercial Readiness (Billing Disabled), Unit Economics & Security/Privacy Controls', () => {
  let db: Database.Database;
  let app: express.Express;
  let adminToken = '';
  let viewerToken = '';
  let viewerId = '';

  beforeAll(async () => {
    db = getDb(':memory:');
    app = express();
    app.use(express.json());
    app.use('/api/v1', createApiV1Router(db));

    const boot = await request(app).post('/api/v1/auth/bootstrap').send({
      email: 'm14-comm-admin@titan.test',
      displayName: 'M14 Commercial Admin',
      password: 'AdminPassword123!',
    });
    expect(boot.status).toBe(201);
    adminToken = boot.body.data.token;

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'm14-comm-user@titan.test',
      displayName: 'M14 Commercial User',
      password: 'UserPassword123!',
    });
    expect(reg.status).toBe(201);
    viewerToken = reg.body.data.token;
    viewerId = reg.body.data.user.id;
  });

  afterAll(() => {
    db.close();
  });

  it('publishes 4 proposed commercial tiers with payment collection strictly disabled and enforces subscription entitlements & usage metering', async () => {
    const catalog = await request(app).get('/api/v1/commercial/plans');
    expect(catalog.status).toBe(200);
    expect(catalog.body.data.billingActive).toBe(false);
    expect(catalog.body.data.paymentCollectionEnabled).toBe(false);
    expect(catalog.body.data.plans).toHaveLength(4);
    expect(catalog.body.data.plans.map((p: any) => p.tierId)).toEqual([
      'FREE_RESEARCH',
      'ADVANCED_RESEARCH',
      'PROFESSIONAL_INTELLIGENCE',
      'INSTITUTIONAL',
    ]);

    // Default user subscription is FREE_RESEARCH / BETA_COMPLIMENTARY (API_ACCESS blocked)
    const sub = await request(app)
      .get('/api/v1/commercial/subscription')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(sub.status).toBe(200);
    expect(sub.body.data.tierId).toBe('FREE_RESEARCH');
    expect(sub.body.data.paymentCollectionEnabled).toBe(false);
    expect(sub.body.data.cardStorageAllowed).toBe(false);

    const checkApiDenied = await request(app)
      .post('/api/v1/commercial/entitlements/check')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ feature: 'API_ACCESS' });
    expect(checkApiDenied.status).toBe(200);
    expect(checkApiDenied.body.data.allowed).toBe(false);

    // Record metered AI request unit
    const meterAi = await request(app)
      .post('/api/v1/commercial/entitlements/check')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ feature: 'AI_REQUESTS', recordMeterUnit: true });
    expect(meterAi.status).toBe(200);
    expect(meterAi.body.data.allowed).toBe(true);

    const usage = await request(app)
      .get('/api/v1/commercial/usage')
      .set('Authorization', `Bearer ${viewerToken}`);
    expect(usage.status).toBe(200);
    expect(usage.body.data.usageByMetric.AI_REQUESTS.used).toBe(1);

    // Admin upgrades user to PROFESSIONAL_INTELLIGENCE -> API_ACCESS now permitted
    const upgrade = await request(app)
      .patch(`/api/v1/admin/commercial/subscriptions/${viewerId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ tierId: 'PROFESSIONAL_INTELLIGENCE', status: 'ACTIVE', gracePeriodDays: 14 });
    expect(upgrade.status).toBe(200);
    expect(upgrade.body.data.tierId).toBe('PROFESSIONAL_INTELLIGENCE');
    expect(upgrade.body.data.gracePeriodEndsUtc).toBeTruthy();

    const checkApiAllowed = await request(app)
      .post('/api/v1/commercial/entitlements/check')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ feature: 'API_ACCESS' });
    expect(checkApiAllowed.body.data.allowed).toBe(true);

    // Cancellation immediately restricts entitlements
    const cancel = await request(app)
      .patch(`/api/v1/admin/commercial/subscriptions/${viewerId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ status: 'CANCELLED', cancelAtPeriodEnd: true });
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.cancelledAtUtc).toBeTruthy();

    const checkAfterCancel = await request(app)
      .post('/api/v1/commercial/entitlements/check')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({ feature: 'API_ACCESS' });
    expect(checkAfterCancel.body.data.allowed).toBe(false);
  });

  it('tracks unit economics separating actual measured costs from explicitly labeled assumed infrastructure costs', async () => {
    const eco = await request(app)
      .get('/api/v1/admin/commercial/unit-economics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(eco.status).toBe(200);
    expect(eco.body.data.billingStatus).toBe('NO_REVENUE_COLLECTED_BETA');
    expect(eco.body.data.measuredCosts.marketDataVendorUsd).toBe(0);
    expect(eco.body.data.assumedInfrastructureCosts.hostingCloudRunUsd.basis).toContain('ASSUMED_ESTIMATE');
    expect(eco.body.data.totals.estimatedOperatingCostPerRegisteredUserUsd).toBeGreaterThan(0);
  });

  it('verifies deep log redaction, security posture report, and AI actor isolation on admin M14 routes', async () => {
    const redacted = redactSensitiveObject({
      authorization: 'Bearer abcdef1234567890abcdef',
      apiKey: 'AIzaSyDummySecretKey1234567890abcd',
      nested: {
        note: 'Do not leak sk-1234567890abcdef1234 or card 4111-1111-1111-1111',
        password: 'SuperSecretPassword!',
      },
      safeField: 'MSFT',
    }) as Record<string, any>;

    expect(redacted.authorization).toBe('[REDACTED]');
    expect(redacted.apiKey).toBe('[REDACTED]');
    expect(redacted.nested.password).toBe('[REDACTED]');
    expect(redacted.nested.note).not.toContain('sk-1234567890abcdef1234');
    expect(redacted.nested.note).not.toContain('4111-1111-1111-1111');
    expect(redacted.safeField).toBe('MSFT');

    // AI actor headers must be hard-blocked on admin commercial & provider routes
    const aiBlocked = await request(app)
      .get('/api/v1/admin/security/posture')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('x-titan-agent-id', 'agent-01');
    expect(aiBlocked.status).toBe(403);
    expect(aiBlocked.body.error.code).toBe('AI_AGENT_FORBIDDEN_DOMAIN');

    const posture = await request(app)
      .get('/api/v1/admin/security/posture')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(posture.status).toBe(200);
    expect(posture.body.data.controls.auditImmutability.status).toBe('VERIFIED');
    expect(posture.body.data.regulatoryDisclaimer).toContain('do NOT constitute formal legal');
    expect(posture.body.data.jurisdictionRequirements.length).toBeGreaterThanOrEqual(3);
  });
});
