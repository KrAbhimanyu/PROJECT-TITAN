import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { getDb } from '../src/server/db/database.ts';
import { createApiV1Router } from '../src/server/routes/apiV1.ts';
import { getInstrumentById } from '../src/server/providers/marketDataProvider.ts';
import { evaluateOrderRisk, updateRiskRules } from '../src/server/services/riskGuardian.ts';
import {
  executeApprovedOrder,
  getPortfolioHoldings,
  reconcileBrokerTimeoutOrder,
  recordBrokerTimeoutForReconciliation,
  requestOrderApproval,
} from '../src/server/services/executionService.ts';
import { bootstrapAdminUser } from '../src/server/services/auth.ts';

function buildTestApp() {
  const db = getDb(':memory:');
  const app = express();
  app.use(express.json());
  app.use('/api/v1', createApiV1Router(db));
  return { db, app };
}

describe('Milestone 10 Task 4 — Risk Guardian Adversarial Verification Suite', () => {
  it('verifies all 13 deterministic Risk Guardian controls independently', () => {
    const db = getDb(':memory:');
    const { portfolio, holdings } = getPortfolioHoldings(db, 'port-global-core');
    const msft = getInstrumentById(db, 'inst-nasdaq-msft')!;
    const niftyCall = getInstrumentById(db, 'inst-drv-nifty-call')!;

    // Control 1: Kill Switch
    updateRiskRules(db, { killSwitchActive: true }, { id: 'admin', role: 'ADMIN', requestId: 'r1' });
    const dKill = evaluateOrderRisk(db, {
      portfolioId: portfolio.id, instrument: msft, side: 'BUY', quantity: 1, orderPrice: msft.lastPrice,
      stopLossPrice: msft.lastPrice * 0.96, executionMode: 'PAPER_SIMULATED', idempotencyKey: 'adv-kill-1',
      portfolioCashUsd: portfolio.cashUsd, holdings,
    });
    expect(dKill.approved).toBe(false);
    expect(dKill.checks.find((c) => c.code === 'KILL_SWITCH_ACTIVE')?.passed).toBe(false);
    updateRiskRules(db, { killSwitchActive: false }, { id: 'admin', role: 'ADMIN', requestId: 'r2' });

    // Control 2: Capital Preservation Mode blocks BUY but permits risk-reducing SELL
    updateRiskRules(db, { capitalPreservationMode: true }, { id: 'admin', role: 'ADMIN', requestId: 'r3' });
    const dPresBuy = evaluateOrderRisk(db, {
      portfolioId: portfolio.id, instrument: msft, side: 'BUY', quantity: 1, orderPrice: msft.lastPrice,
      stopLossPrice: msft.lastPrice * 0.96, executionMode: 'PAPER_SIMULATED', idempotencyKey: 'adv-pres-buy',
      portfolioCashUsd: portfolio.cashUsd, holdings,
    });
    const dPresSell = evaluateOrderRisk(db, {
      portfolioId: portfolio.id, instrument: msft, side: 'SELL', quantity: 2, orderPrice: msft.lastPrice,
      stopLossPrice: null, executionMode: 'PAPER_SIMULATED', idempotencyKey: 'adv-pres-sell',
      portfolioCashUsd: portfolio.cashUsd, holdings,
    });
    expect(dPresBuy.checks.find((c) => c.code === 'CAPITAL_PRESERVATION_MODE')?.passed).toBe(false);
    expect(dPresSell.checks.find((c) => c.code === 'CAPITAL_PRESERVATION_MODE')?.passed).toBe(true);
    updateRiskRules(db, { capitalPreservationMode: false }, { id: 'admin', role: 'ADMIN', requestId: 'r4' });

    // Control 4 & 5: Stale / simulated data + Derivatives restriction on LIVE_BROKER
    const staleDeriv = { ...niftyCall, freshnessSeconds: 7200 };
    const dLiveDeriv = evaluateOrderRisk(db, {
      portfolioId: portfolio.id, instrument: staleDeriv, side: 'BUY', quantity: 1, orderPrice: staleDeriv.lastPrice,
      stopLossPrice: staleDeriv.lastPrice * 0.9, executionMode: 'LIVE_BROKER', idempotencyKey: 'adv-deriv-live',
      portfolioCashUsd: portfolio.cashUsd, holdings,
    });
    expect(dLiveDeriv.approved).toBe(false);
    expect(dLiveDeriv.checks.find((c) => c.code === 'DATA_FRESHNESS_AND_LICENSE')?.passed).toBe(false);
    expect(dLiveDeriv.checks.find((c) => c.code === 'DERIVATIVES_RESTRICTED')?.passed).toBe(false);

    // Control 6: Insufficient Funds (BUY) and Uncovered Short (SELL)
    const dFunds = evaluateOrderRisk(db, {
      portfolioId: portfolio.id, instrument: msft, side: 'BUY', quantity: 500, orderPrice: msft.lastPrice,
      stopLossPrice: msft.lastPrice * 0.95, executionMode: 'PAPER_SIMULATED', idempotencyKey: 'adv-funds',
      portfolioCashUsd: 100, holdings,
    });
    expect(dFunds.checks.find((c) => c.code === 'INSUFFICIENT_FUNDS')?.passed).toBe(false);

    const dShort = evaluateOrderRisk(db, {
      portfolioId: portfolio.id, instrument: msft, side: 'SELL', quantity: 9999, orderPrice: msft.lastPrice,
      stopLossPrice: null, executionMode: 'PAPER_SIMULATED', idempotencyKey: 'adv-short',
      portfolioCashUsd: portfolio.cashUsd, holdings,
    });
    expect(dShort.checks.find((c) => c.code === 'INSUFFICIENT_HOLDING_QTY')?.passed).toBe(false);

    // Controls 7, 8, 9, 10: Trade Risk, Single Position, Sector, Asset Class breaches
    updateRiskRules(db, { maxPositionPct: 5, maxSectorPct: 10, maxAssetClassPct: 15 }, { id: 'admin', role: 'ADMIN', requestId: 'r5' });
    const dConc = evaluateOrderRisk(db, {
      portfolioId: portfolio.id, instrument: msft, side: 'BUY', quantity: 120, orderPrice: msft.lastPrice,
      stopLossPrice: msft.lastPrice * 0.5, executionMode: 'PAPER_SIMULATED', idempotencyKey: 'adv-conc',
      portfolioCashUsd: 500_000, holdings,
    });
    expect(dConc.checks.find((c) => c.code === 'MAX_TRADE_RISK_PCT')?.passed).toBe(false);
    expect(dConc.checks.find((c) => c.code === 'MAX_POSITION_SIZE_PCT')?.passed).toBe(false);
    expect(dConc.checks.find((c) => c.code === 'SECTOR_CONCENTRATION_PCT')?.passed).toBe(false);
    expect(dConc.checks.find((c) => c.code === 'ASSET_CLASS_CONCENTRATION_PCT')?.passed).toBe(false);

    // Control 11: Liquidity ADV Participation breach
    const illiquid = { ...msft, volume20dAvg: 50 };
    const dLiq = evaluateOrderRisk(db, {
      portfolioId: portfolio.id, instrument: illiquid, side: 'BUY', quantity: 10, orderPrice: illiquid.lastPrice,
      stopLossPrice: illiquid.lastPrice * 0.99, executionMode: 'PAPER_SIMULATED', idempotencyKey: 'adv-liq',
      portfolioCashUsd: portfolio.cashUsd, holdings,
    });
    expect(dLiq.checks.find((c) => c.code === 'LIQUIDITY_PARTICIPATION_CAP')?.passed).toBe(false);

    // Controls 12 & 13: Daily Loss Limit & Max Drawdown Circuit Breakers
    const dCircuit = evaluateOrderRisk(db, {
      portfolioId: portfolio.id, instrument: msft, side: 'BUY', quantity: 1, orderPrice: msft.lastPrice,
      stopLossPrice: msft.lastPrice * 0.98, executionMode: 'PAPER_SIMULATED', idempotencyKey: 'adv-circuit',
      portfolioCashUsd: portfolio.cashUsd, holdings,
      simulatedDailyPnlPct: -4.5,
      simulatedCurrentDrawdownPct: -15.2,
    });
    expect(dCircuit.checks.find((c) => c.code === 'DAILY_LOSS_LIMIT_PCT')?.passed).toBe(false);
    expect(dCircuit.checks.find((c) => c.code === 'MAX_DRAWDOWN_LIMIT_PCT')?.passed).toBe(false);
    db.close();
  });

  it('blocks duplicate submissions, concurrent approval replay, expired approvals, and mutated price/quantity/orderType', () => {
    const db = getDb(':memory:');
    const app1 = requestOrderApproval(db, {
      portfolioId: 'port-global-core',
      instrumentId: 'inst-bond-us10y',
      side: 'BUY',
      quantity: 5,
      orderType: 'LIMIT',
      limitPrice: 99.0,
      stopLossPrice: 95.0,
      executionMode: 'PAPER_SIMULATED',
      idempotencyKey: 'adv-idem-dup-001',
      actorId: 'tester',
      actorRole: 'ANALYST',
      requestId: 'req-1',
    });
    expect(app1.status).toBe('PENDING_CONFIRMATION');

    // Duplicate idempotency key must be vetoed by Risk Guardian Control 3
    const dupApp = requestOrderApproval(db, {
      portfolioId: 'port-global-core',
      instrumentId: 'inst-bond-us10y',
      side: 'BUY',
      quantity: 5,
      orderType: 'LIMIT',
      limitPrice: 99.0,
      stopLossPrice: 95.0,
      executionMode: 'PAPER_SIMULATED',
      idempotencyKey: 'adv-idem-dup-001',
      actorId: 'tester',
      actorRole: 'ANALYST',
      requestId: 'req-2',
    });
    expect(dupApp.status).toBe('REJECTED');
    expect(dupApp.riskDecision.checks.find((c) => c.code === 'DUPLICATE_IDEMPOTENCY_KEY')?.passed).toBe(false);

    // Mutated quantity, price, or orderType must invalidate approval
    const mutApp = requestOrderApproval(db, {
      portfolioId: 'port-global-core',
      instrumentId: 'inst-bond-us10y',
      side: 'BUY',
      quantity: 5,
      orderType: 'LIMIT',
      limitPrice: 99.0,
      stopLossPrice: 95.0,
      executionMode: 'PAPER_SIMULATED',
      idempotencyKey: 'adv-mut-001',
      actorId: 'tester',
      actorRole: 'ANALYST',
      requestId: 'req-3',
    });
    expect(() =>
      executeApprovedOrder(db, {
        approvalId: mutApp.approvalId,
        exactOrderHash: mutApp.exactOrderHash,
        verifyParams: { quantity: 6 }, // changed quantity
        actorId: 'tester',
        actorRole: 'ANALYST',
        requestId: 'req-4',
      })
    ).toThrow(/Order parameters changed/);

    // Changed limit price / order type on fresh approval
    const mutPriceApp = requestOrderApproval(db, {
      portfolioId: 'port-global-core',
      instrumentId: 'inst-bond-us10y',
      side: 'BUY',
      quantity: 5,
      orderType: 'LIMIT',
      limitPrice: 99.0,
      stopLossPrice: 95.0,
      executionMode: 'PAPER_SIMULATED',
      idempotencyKey: 'adv-mut-002',
      actorId: 'tester',
      actorRole: 'ANALYST',
      requestId: 'req-5',
    });
    expect(() =>
      executeApprovedOrder(db, {
        approvalId: mutPriceApp.approvalId,
        exactOrderHash: mutPriceApp.exactOrderHash,
        verifyParams: { orderType: 'MARKET', limitPrice: null },
        actorId: 'tester',
        actorRole: 'ANALYST',
        requestId: 'req-6',
      })
    ).toThrow(/Order parameters changed/);

    // Expired approval must fail closed
    const expApp = requestOrderApproval(db, {
      portfolioId: 'port-global-core',
      instrumentId: 'inst-bond-us10y',
      side: 'BUY',
      quantity: 2,
      orderType: 'MARKET',
      stopLossPrice: 95.0,
      executionMode: 'PAPER_SIMULATED',
      idempotencyKey: 'adv-exp-001',
      actorId: 'tester',
      actorRole: 'ANALYST',
      requestId: 'req-7',
    });
    db.prepare("UPDATE order_approvals SET expires_at_utc = '2020-01-01T00:00:00.000Z' WHERE approval_id = ?").run(expApp.approvalId);
    expect(() =>
      executeApprovedOrder(db, {
        approvalId: expApp.approvalId,
        exactOrderHash: expApp.exactOrderHash,
        actorId: 'tester',
        actorRole: 'ANALYST',
        requestId: 'req-8',
      })
    ).toThrow(/expired/i);

    // Atomic single-use execution & replay rejection
    const filled = executeApprovedOrder(db, {
      approvalId: app1.approvalId,
      exactOrderHash: app1.exactOrderHash,
      actorId: 'tester',
      actorRole: 'ANALYST',
      requestId: 'req-9',
    });
    expect(filled.status).toBe('FILLED_SIMULATED');

    // Replay attempt must fail deterministically
    expect(() =>
      executeApprovedOrder(db, {
        approvalId: app1.approvalId,
        exactOrderHash: app1.exactOrderHash,
        actorId: 'tester',
        actorRole: 'ANALYST',
        requestId: 'req-10',
      })
    ).toThrow(/cannot be executed/i);
    db.close();
  });

  it('handles broker acceptance followed by timeout safely without auto-retry until state reconciliation', () => {
    const db = getDb(':memory:');
    const approval = requestOrderApproval(db, {
      portfolioId: 'port-global-core',
      instrumentId: 'inst-bond-us10y',
      side: 'BUY',
      quantity: 3,
      orderType: 'MARKET',
      stopLossPrice: 94,
      executionMode: 'PAPER_SIMULATED',
      idempotencyKey: 'adv-timeout-001',
      actorId: 'ops',
      actorRole: 'ADMIN',
      requestId: 'req-t1',
    });

    const ticket = recordBrokerTimeoutForReconciliation(db, {
      approvalId: approval.approvalId,
      brokerId: 'brk-zerodha',
      timeoutError: 'ETIMEDOUT after socket write',
      actorId: 'ops',
      actorRole: 'ADMIN',
      requestId: 'req-t2',
    });
    expect(ticket.state).toBe('TIMEOUT_RECONCILIATION_REQUIRED');
    expect(ticket.autoRetryPermitted).toBe(false);

    // Attempting to execute or retry the timed-out approval must be blocked!
    expect(() =>
      executeApprovedOrder(db, {
        approvalId: approval.approvalId,
        exactOrderHash: approval.exactOrderHash,
        actorId: 'ops',
        actorRole: 'ADMIN',
        requestId: 'req-t3',
      })
    ).toThrow(/cannot be executed/i);

    // Reconcile against broker state showing order WAS actually filled at broker
    const resolved = reconcileBrokerTimeoutOrder(db, {
      idempotencyKey: ticket.idempotencyKey,
      brokerObservedState: 'FILLED',
      brokerOrderRef: 'BRK-99881122',
      actorId: 'ops',
      actorRole: 'ADMIN',
      requestId: 'req-t4',
    });
    expect(resolved.finalState).toBe('RECONCILED_FILLED');
    expect(resolved.safeToSubmitNewOrder).toBe(false);
    db.close();
  });

  it('blocks AI agent actors and unauthorized callers from tampering with Risk Guardian or executing orders', async () => {
    const { db, app } = buildTestApp();
    const admin = bootstrapAdminUser(db, {
      email: 'admin@titan.test',
      displayName: 'Admin',
      password: 'StrongPassword!123',
      requestId: 'boot-1',
    });

    // Unauthenticated Risk Guardian mutation -> 401
    const unauthRes = await request(app).put('/api/v1/risk/rules').send({ maxPositionPct: 49 });
    expect(unauthRes.status).toBe(401);

    // AI Agent actor header attempting to modify Risk Guardian even with valid token -> 403
    const aiRiskRes = await request(app)
      .put('/api/v1/risk/rules')
      .set('Authorization', `Bearer ${admin.token}`)
      .set('X-Titan-Agent-Id', 'agent-17')
      .send({ killSwitchActive: false, maxPositionPct: 50 });
    expect(aiRiskRes.status).toBe(403);
    expect(aiRiskRes.body.error.code).toBe('AI_AGENT_FORBIDDEN_DOMAIN');

    // AI Agent actor header attempting to submit an order approval -> 403
    const aiOrderRes = await request(app)
      .post('/api/v1/orders/approve')
      .set('X-Titan-Agent-Id', 'agent-02')
      .send({
        instrumentId: 'inst-bond-us10y',
        side: 'BUY',
        quantity: 2,
        idempotencyKey: 'ai-rogue-order-1',
      });
    expect(aiOrderRes.status).toBe(403);
    expect(aiOrderRes.body.error.code).toBe('AI_AGENT_FORBIDDEN_DOMAIN');
    db.close();
  });
});
