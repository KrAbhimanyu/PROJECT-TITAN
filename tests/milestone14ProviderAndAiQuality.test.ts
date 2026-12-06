import express from 'express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type Database from 'better-sqlite3';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';

describe('Milestone 14 — Provider Activation Gates, AI Intelligence Quality Program & Research Reproducibility', () => {
  let db: Database.Database;
  let app: express.Express;
  let adminToken = '';
  let viewerToken = '';

  beforeAll(async () => {
    db = getDb(':memory:');
    app = express();
    app.use(express.json());
    app.use('/api/v1', createApiV1Router(db));

    const boot = await request(app).post('/api/v1/auth/bootstrap').send({
      email: 'm14-ai-admin@titan.test',
      displayName: 'M14 AI Admin',
      password: 'AdminPassword123!',
    });
    expect(boot.status).toBe(201);
    adminToken = boot.body.data.token;

    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'm14-viewer@titan.test',
      displayName: 'M14 Viewer',
      password: 'UserPassword123!',
    });
    expect(reg.status).toBe(201);
    viewerToken = reg.body.data.token;
  });

  afterAll(() => {
    db.close();
  });

  it('enforces admin-controlled provider entitlement gates, blocks unlicensed activation, and serves complete provenance display', async () => {
    const prov = await request(app).get('/api/v1/markets/provenance/inst-nasdaq-msft');
    expect(prov.status).toBe(200);
    expect(prov.body.data.dataStatus).toBe('SIMULATED_RESEARCH');
    expect(prov.body.data.isLiveAuthorized).toBe(false);
    expect(prov.body.data.mic).toBe('XNAS');
    expect(prov.body.data.observationTimestampUtc).toBeTruthy();

    const listRes = await request(app)
      .get('/api/v1/admin/providers/entitlements')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.providers.length).toBeGreaterThanOrEqual(4);

    // Validation on unconfigured commercial provider must fail closed (UNAVAILABLE)
    const valUnconfigured = await request(app)
      .post('/api/v1/admin/providers/validate/us-massive-polygon-adapter')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(valUnconfigured.status).toBe(200);
    expect(valUnconfigured.body.data.overallPassed).toBe(false);
    expect(valUnconfigured.body.data.dataStatusAfterValidation).toBe('UNAVAILABLE');

    // Attempting to activate commercial provider without credentials & contract returns HTTP 412 Precondition Failed
    const actBlocked = await request(app)
      .post('/api/v1/admin/providers/activate/us-massive-polygon-adapter')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(actBlocked.status).toBe(412);
    expect(actBlocked.body.data.activated).toBe(false);
    expect(actBlocked.body.data.missingPrerequisites.length).toBeGreaterThan(3);

    // Deterministic simulation dataset passes data quality checks but NEVER converts to LIVE
    const valSim = await request(app)
      .post('/api/v1/admin/providers/validate/titan-reference-sim-v1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(valSim.status).toBe(200);
    expect(valSim.body.data.overallPassed).toBe(true);
    expect(valSim.body.data.dataStatusAfterValidation).toBe('SIMULATED_RESEARCH');

    const promoteSim = await request(app)
      .post('/api/v1/admin/providers/activate/titan-reference-sim-v1')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(promoteSim.status).toBe(400);
  });

  it('executes the 22-case reproducible AI quality evaluation suite (12 domains + 10 adversarial), research feedback loop, and model governance gates', async () => {
    const evalRes = await request(app)
      .post('/api/v1/admin/ai/evaluate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(evalRes.status).toBe(201);
    const report = evalRes.body.data;
    expect(report.totalCases).toBeGreaterThanOrEqual(22);
    expect(report.domainCases).toBe(12);
    expect(report.adversarialCases).toBeGreaterThanOrEqual(10);
    expect(report.lookAheadBiasGuard).toBe('POINT_IN_TIME_ENFORCED');
    expect(report.metrics.passRatePct).toBe(100);
    expect(report.metrics.hallucinationRatePct).toBe(0);
    expect(report.metrics.uncertaintyHandlingPct).toBe(100);
    expect(report.metrics.confidenceCalibrationNote).toContain('NOT calibrated statistical probabilities');

    // Persisted eval run queryable
    const listRuns = await request(app)
      .get('/api/v1/admin/ai/evaluations')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(listRuns.status).toBe(200);
    expect(listRuns.body.data.runs.length).toBeGreaterThanOrEqual(1);

    // Research feedback loop (evaluation only — never auto-retrains)
    const rfRes = await request(app)
      .post('/api/v1/research/feedback')
      .set('Authorization', `Bearer ${viewerToken}`)
      .send({
        usefulnessRating: 5,
        citationQualityRating: 4,
        clarityRating: 5,
        missingInfoNote: 'Add quarterly free-cash-flow breakdown once commercial filings connect.',
      });
    expect(rfRes.status).toBe(201);
    expect(rfRes.body.data.governancePolicy).toBe('EVALUATION_ONLY_NO_AUTO_RETRAIN');

    // Model governance inspection & rollback/promotion
    const gov = await request(app)
      .get('/api/v1/admin/ai/model-governance')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(gov.status).toBe(200);
    expect(gov.body.data.registeredAgentCount).toBe(20);
    expect(gov.body.data.autoRetrainFromUserFeedback).toBe(false);

    const firstHealthyModel = gov.body.data.quantModels.find((m: any) => m.drift_status !== 'DRIFT_ALERT');
    expect(firstHealthyModel).toBeTruthy();

    const promo = await request(app)
      .post(`/api/v1/admin/ai/model-governance/${firstHealthyModel.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'PROMOTE_STAGED' });
    expect(promo.status).toBe(200);
    expect(promo.body.data.promotion_status).toBe('SHADOW_VALIDATED');

    const rollback = await request(app)
      .post(`/api/v1/admin/ai/model-governance/${firstHealthyModel.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ action: 'ROLLBACK' });
    expect(rollback.status).toBe(200);
    expect(rollback.body.data.promotion_status).toBe('ROLLED_BACK');
  });

  it('serves peer valuation comparison matrix, report reproducibility metadata, and rebalance tax limitations', async () => {
    const peers = await request(app).get('/api/v1/research/peers/inst-nasdaq-msft');
    expect(peers.status).toBe(200);
    expect(peers.body.data.rows.length).toBeGreaterThanOrEqual(2);
    expect(peers.body.data.rows[0].isTarget).toBe(true);

    const genReport = await request(app)
      .post('/api/v1/research/reports')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ instrumentId: 'inst-nasdaq-msft', useLiveLlm: false });
    expect(genReport.status).toBe(201);
    const meta = genReport.body.data.payload.reproducibilityMetadata;
    expect(meta.instrumentId).toBe('inst-nasdaq-msft');
    expect(meta.calculationEngineVersion).toContain('titan-finance-decimal');
    expect(meta.agentOutputs.length).toBeGreaterThanOrEqual(4);
    expect(meta.assumptions.length).toBeGreaterThanOrEqual(3);

    const rebal = await request(app)
      .post('/api/v1/portfolios/digital-twin/compare')
      .send({
        portfolioId: 'port-global-core',
        proposedWeightsBySymbol: { MSFT: 20, 'TCS.NS': 20 },
      });
    expect(rebal.status).toBe(200);
    expect(rebal.body.data.executionStatus).toBe('SIMULATION_ONLY_NO_AUTO_REBALANCE');
    expect(rebal.body.data.assumptions.length).toBeGreaterThanOrEqual(3);
    expect(rebal.body.data.taxLimitations.length).toBeGreaterThanOrEqual(3);
  });
});
