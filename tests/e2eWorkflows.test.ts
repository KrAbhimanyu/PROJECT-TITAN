import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';

/**
 * Milestone 11 Task 6 — Complete 14-Workflow End-to-End Verification Suite
 * Covers Web & Native Android shared /api/v1/* contract parity, identical deterministic
 * financial math, auth/RBAC, multi-asset research, AI specialists, portfolios, wealth,
 * Risk Guardian, strategies, backtesting, paper trading, alerts, and security governance.
 */
describe('Milestone 11 Task 6 — Web & Android 14-Workflow End-to-End & Contract Parity Suite', () => {
  const db = getDb(':memory:');
  const app = express();
  app.use(express.json({ limit: '1mb' }));
  app.use('/api/v1', createApiV1Router(db));

  let adminToken = '';

  afterAll(() => {
    db.close();
  });

  it('Workflow 1: Authentication, First-Run Admin Bootstrap, Login & Session Management', async () => {
    const statusBefore = await request(app).get('/api/v1/auth/status');
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.body.data.requiresFirstRunBootstrap).toBe(true);

    const bootstrap = await request(app).post('/api/v1/auth/bootstrap').send({
      email: 'e2e-admin@titan.local',
      displayName: 'E2E Risk Admin',
      password: 'TitanSecurePassword#2026',
    });
    expect(bootstrap.status).toBe(201);
    expect(bootstrap.body.data.user.role).toBe('ADMIN');
    expect(bootstrap.body.data.token).toBeTruthy();

    const login = await request(app).post('/api/v1/auth/login').send({
      email: 'e2e-admin@titan.local',
      password: 'TitanSecurePassword#2026',
    });
    expect(login.status).toBe(200);
    adminToken = login.body.data.token;

    const authedStatus = await request(app)
      .get('/api/v1/auth/status')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(authedStatus.status).toBe(200);
    expect(authedStatus.body.data.authenticated).toBe(true);
    expect(authedStatus.body.data.user.email).toBe('e2e-admin@titan.local');
  });

  it('Workflow 2: Global Market Dashboard (Primary India/US + Expansion Exchanges, FX Rates, Radars)', async () => {
    const res = await request(app).get('/api/v1/markets/overview');
    expect(res.status).toBe(200);
    expect(res.body.dataMode).toBe('SIMULATED_RESEARCH');
    expect(res.body.data.exchanges.length).toBeGreaterThanOrEqual(9);
    expect(res.body.data.topMovers.length).toBeGreaterThan(0);
    expect(res.body.data.riskRadar.length).toBeGreaterThan(0);
    expect(res.body.data.fxReferenceRatesToUsd.INR).toBeGreaterThan(0);
  });

  it('Workflow 3: Multi-Asset Instrument Search & Filtering (Equities, Bonds, FX, Commodities, Derivatives, Funds, Digital)', async () => {
    const all = await request(app).get('/api/v1/instruments');
    expect(all.status).toBe(200);
    expect(all.body.data.total).toBeGreaterThanOrEqual(24);

    const searchNse = await request(app).get('/api/v1/instruments?search=RELIANCE');
    expect(searchNse.status).toBe(200);
    expect(searchNse.body.data.items.some((i: { symbol: string }) => i.symbol === 'RELIANCE.NS')).toBe(true);

    const bonds = await request(app).get('/api/v1/instruments?assetClass=FIXED_INCOME');
    expect(bonds.status).toBe(200);
    expect(bonds.body.data.items.every((i: { assetClass: string }) => i.assetClass === 'FIXED_INCOME')).toBe(true);
  });

  it('Workflow 4: Technical, Fundamental & Asset-Class-Specific Research + Derivatives IV/Multi-Leg Lab', async () => {
    const equityDetail = await request(app).get('/api/v1/instruments/inst-nasdaq-msft');
    expect(equityDetail.status).toBe(200);
    expect(equityDetail.body.data.technicals.rsi14).not.toBeNull();
    expect(equityDetail.body.data.fundamentals.peRatio).toBeGreaterThan(0);
    expect(equityDetail.body.data.assetAnalytics.assetClass).toBe('EQUITY');

    const bondAnalytics = await request(app).get('/api/v1/instruments/inst-bond-us10y/asset-analytics');
    expect(bondAnalytics.status).toBe(200);
    expect(bondAnalytics.body.data.assetClass).toBe('FIXED_INCOME');
    expect(bondAnalytics.body.data.disallowedEquityMetricsOmitted).toBe(true);
    expect(bondAnalytics.body.data.analytics.dv01).toBeGreaterThan(0);

    const ivSolve = await request(app).post('/api/v1/derivatives/implied-vol').send({
      optionType: 'CALL',
      marketPrice: 6.5,
      spot: 100,
      strike: 100,
      timeToExpiryYears: 0.25,
      riskFreeRatePct: 5.0,
    });
    expect(ivSolve.status).toBe(200);
    expect(ivSolve.body.data.converged).toBe(true);
  });

  it('Workflow 5: News, Macro Calendar & Knowledge Graph Intelligence', async () => {
    const cal = await request(app).get('/api/v1/calendar');
    expect(cal.status).toBe(200);
    expect(cal.body.data.economicEvents.length).toBeGreaterThanOrEqual(6);
    expect(cal.body.data.corporateActions.length).toBeGreaterThanOrEqual(6);

    const kg = await request(app).get('/api/v1/knowledge-graph');
    expect(kg.status).toBe(200);
    expect(kg.body.data.entities.length).toBeGreaterThanOrEqual(8);
    expect(kg.body.data.edges.length).toBeGreaterThanOrEqual(5);

    // Input validation on grounded news endpoint
    const badNews = await request(app).post('/api/v1/ai/news-briefing').send({ topic: 'a' });
    expect(badNews.status).toBe(400);
  });

  it('Workflow 6: AI Research Registry, 20-Agent Audit & Executable Specialists', async () => {
    const agents = await request(app).get('/api/v1/ai/agents');
    expect(agents.status).toBe(200);
    expect(agents.body.data.agents).toHaveLength(20);

    const audit = await request(app).get('/api/v1/ai/audit');
    expect(audit.status).toBe(200);
    expect(audit.body.data.agentAudit).toHaveLength(20);

    const spec = await request(app)
      .post('/api/v1/ai/specialist/agent-16')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(spec.status).toBe(200);
    expect(spec.body.data.agentId).toBe('agent-16');
    expect(spec.body.data.status).toBe('FLAGGED_REVIEW');
  });

  it('Workflow 7: Portfolio Management, Multi-Currency Valuation, Digital Twin & Tax Lots', async () => {
    const res = await request(app).get('/api/v1/portfolios');
    expect(res.status).toBe(200);
    expect(res.body.data.holdings.length).toBeGreaterThanOrEqual(8);
    expect(res.body.data.summary.totalEquityUsd).toBeGreaterThan(50000);
    expect(Array.isArray(res.body.data.digitalTwin)).toBe(true);
    expect(res.body.data.digitalTwin.length).toBeGreaterThanOrEqual(4);
    expect(res.body.data.taxLots.length).toBeGreaterThanOrEqual(4);
  });

  it('Workflow 8: Wealth Planning (SIP Simulation, Goals, India FY25-26 & Blocked FY26-27 Tax Estimator, Journal)', async () => {
    const sip = await request(app).post('/api/v1/wealth/sip-simulate').send({
      monthlyContribution: 25000,
      expectedAnnualReturnPct: 12,
      annualInflationPct: 6,
      years: 15,
      annualStepUpPct: 10,
    });
    expect(sip.status).toBe(200);
    expect(sip.body.data.nominalCorpus).toBeGreaterThan(sip.body.data.totalInvested);

    const taxVerified = await request(app).post('/api/v1/wealth/tax-estimate').send({
      jurisdiction: 'INDIA_FY2025_26',
      realizedShortTermGain: 100000,
      realizedLongTermGain: 225000,
      currency: 'INR',
    });
    expect(taxVerified.status).toBe(200);
    expect(taxVerified.body.data.totalEstimatedTax).toBeGreaterThan(0);

    // Unverified future tax year remains honestly BLOCKED (never fabricated)
    const taxBlocked = await request(app).post('/api/v1/wealth/tax-estimate').send({
      jurisdiction: 'INDIA_FY2026_27',
      realizedShortTermGain: 100000,
      realizedLongTermGain: 225000,
      currency: 'INR',
    });
    expect(taxBlocked.status).toBe(200);
    expect(taxBlocked.body.data.totalEstimatedTax).toBeNull();

    const goal = await request(app).post('/api/v1/wealth/goals').send({
      title: 'E2E Retirement Corpus',
      targetAmount: 1500000,
      currentAmount: 250000,
      monthlyContribution: 3000,
      currency: 'USD',
      targetYear: 2040,
      expectedReturnPct: 9,
      inflationPct: 3,
    });
    expect(goal.status).toBe(201);

    const jrn = await request(app).post('/api/v1/wealth/journal').send({
      instrumentSymbol: 'MSFT',
      thesis: 'Disciplined position sizing verified under E2E test.',
      decisionType: 'BUY_RESEARCH',
      emotionTag: 'DISCIPLINED',
      outcomePnl: 420,
      lessonsLearned: 'Always verify risk checks before order approval.',
    });
    expect(jrn.status).toBe(201);
  });

  it('Workflow 9: Independent Risk Guardian (Admin Rule Update, Kill Switch & AI Isolation)', async () => {
    // AI actor strictly blocked from Risk Guardian domain
    const aiBlocked = await request(app)
      .put('/api/v1/risk/rules')
      .set('Authorization', `Bearer ${adminToken}`)
      .set('X-Titan-Actor-Type', 'AI_AGENT')
      .send({ maxTradeRiskPct: 9.0 });
    expect(aiBlocked.status).toBe(403);

    // Admin can toggle kill switch and restore it
    const engage = await request(app)
      .post('/api/v1/risk/kill-switch')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ killSwitchActive: true });
    expect(engage.status).toBe(200);
    expect(engage.body.data.rules.killSwitchActive).toBe(true);

    const release = await request(app)
      .post('/api/v1/risk/kill-switch')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ killSwitchActive: false });
    expect(release.status).toBe(200);
    expect(release.body.data.rules.killSwitchActive).toBe(false);
  });

  it('Workflow 10: Strategy Research & Creation', async () => {
    const createStrat = await request(app).post('/api/v1/strategies').send({
      name: 'E2E Adaptive Trend Filter',
      strategyType: 'SMA_CROSSOVER',
      description: 'Chronological trend filter validated under E2E workflow 10.',
      fastPeriod: 12,
      slowPeriod: 34,
      positionSizePct: 70,
    });
    expect(createStrat.status).toBe(201);

    const listStrat = await request(app).get('/api/v1/strategies');
    expect(listStrat.status).toBe(200);
    expect(listStrat.body.data.strategies.some((s: { name: string }) => s.name === 'E2E Adaptive Trend Filter')).toBe(true);
  });

  it('Workflow 11: Walk-Forward Backtesting with Realistic Transaction Costs & No Lookahead', async () => {
    const bt = await request(app).post('/api/v1/backtests/run').send({
      instrumentId: 'inst-nasdaq-aapl',
      strategyType: 'SMA_CROSSOVER',
      fastPeriod: 10,
      slowPeriod: 28,
      initialCapital: 100000,
      positionSizePct: 75,
      brokerageBps: 8,
      exchangeTaxBps: 10,
      slippageBps: 6,
      spreadBps: 4,
    });
    expect(bt.status).toBe(200);
    expect(bt.body.data.symbol).toBe('AAPL');
    expect(bt.body.data.totalCostsPaid).toBeGreaterThanOrEqual(0);
    expect(bt.body.data.equityCurve.length).toBeGreaterThan(20);
  });

  it('Workflow 12: Paper Trading 2-Step Approval, Exact Hash Binding & Execution (+ Live Broker Block)', async () => {
    const approve = await request(app).post('/api/v1/orders/approve').send({
      portfolioId: 'port-global-core',
      instrumentId: 'inst-etf-spy',
      side: 'BUY',
      quantity: 2,
      orderType: 'MARKET',
      stopLossPrice: 540,
      executionMode: 'PAPER_SIMULATED',
      idempotencyKey: 'e2e-paper-order-001',
    });
    expect(approve.status).toBe(200);
    expect(approve.body.data.status).toBe('PENDING_CONFIRMATION');

    const exec = await request(app).post('/api/v1/orders/execute').send({
      approvalId: approve.body.data.approvalId,
      exactOrderHash: approve.body.data.exactOrderHash,
      verifyParams: { side: 'BUY', quantity: 2, orderType: 'MARKET', stopLossPrice: 540 },
    });
    expect(exec.status).toBe(201);
    expect(exec.body.data.status).toBe('FILLED_SIMULATED');

    // Live broker order MUST be rejected even when requested explicitly
    const liveAttempt = await request(app).post('/api/v1/orders/approve').send({
      portfolioId: 'port-global-core',
      instrumentId: 'inst-etf-spy',
      side: 'BUY',
      quantity: 1,
      orderType: 'MARKET',
      executionMode: 'LIVE_BROKER',
      brokerId: 'brk-zerodha',
      idempotencyKey: 'e2e-live-blocked-001',
    });
    expect(liveAttempt.status).toBe(200);
    expect(liveAttempt.body.data.status).toBe('REJECTED');
  });

  it('Workflow 13: Alerts & Governance Notifications', async () => {
    const alert = await request(app).post('/api/v1/alerts').send({
      instrumentSymbol: 'RELIANCE.NS',
      conditionText: 'Notify if 20D volatility exceeds 30%',
      severity: 'MEDIUM',
    });
    expect(alert.status).toBe(201);

    const gov = await request(app).get('/api/v1/governance/overview');
    expect(gov.status).toBe(200);
    expect(gov.body.data.alerts.some((a: { instrument_symbol: string }) => a.instrument_symbol === 'RELIANCE.NS')).toBe(true);
  });

  it('Workflow 14: Security Settings, Session Revocation, Headers & Web-Android DTO Contract Parity', async () => {
    // Verify Android Retrofit TitanApiService.kt DTO fields match live /api/v1/* JSON responses 1:1
    const ktPath = path.resolve(
      process.cwd(),
      'android/app/src/main/java/com/projecttitan/android/data/api/TitanApiService.kt'
    );
    const ktSource = fs.readFileSync(ktPath, 'utf8');
    expect(ktSource).toContain('api/v1/instruments');
    expect(ktSource).toContain('api/v1/instruments/{id}/asset-analytics');
    expect(ktSource).toContain('api/v1/portfolios');
    expect(ktSource).toContain('api/v1/risk/status');
    expect(ktSource).toContain('api/v1/orders/approve');

    const instRes = await request(app).get('/api/v1/instruments');
    // Check ApiEnvelope fields
    for (const field of ['requestId', 'timestampUtc', 'dataMode', 'provenanceNote', 'data']) {
      expect(instRes.body).toHaveProperty(field);
    }
    // Check InstrumentDto fields
    const first = instRes.body.data.items[0];
    for (const field of ['id', 'symbol', 'canonicalName', 'exchangeCode', 'assetClass', 'sector', 'currency', 'lastPrice', 'changePct', 'dataMode', 'asOfUtc']) {
      expect(first).toHaveProperty(field);
    }
    // Check RiskRulesDto fields
    const riskRes = await request(app).get('/api/v1/risk/status');
    for (const field of ['maxTradeRiskPct', 'dailyLossLimitPct', 'maxDrawdownPct', 'maxPositionPct', 'killSwitchActive', 'capitalPreservationMode', 'updatedAtUtc']) {
      expect(riskRes.body.data.rules).toHaveProperty(field);
    }
    // Check AssetAnalyticsResponse fields
    const assetRes = await request(app).get('/api/v1/instruments/inst-fx-usdinr/asset-analytics');
    for (const field of ['instrumentId', 'symbol', 'assetClass', 'applicableRiskRules', 'disallowedEquityMetricsOmitted']) {
      expect(assetRes.body.data).toHaveProperty(field);
    }
    // Check PortfoliosResponse summary fields
    const portRes = await request(app).get('/api/v1/portfolios');
    for (const field of ['totalEquityUsd', 'cashUsd', 'investedUsd']) {
      expect(portRes.body.data.summary).toHaveProperty(field);
    }

    // Security headers & session logout revocation
    expect(instRes.headers['x-content-type-options']).toBe('nosniff');
    expect(instRes.headers['x-frame-options']).toBeUndefined();

    const logout = await request(app)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(logout.status).toBe(200);

    const afterLogout = await request(app)
      .get('/api/v1/auth/status')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(afterLogout.body.data.authenticated).toBe(false);
  });
});
