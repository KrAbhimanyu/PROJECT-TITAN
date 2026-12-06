import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type { OrderApproval, PaperOrderRecord, PortfolioHolding } from '../../shared/types.ts';
import { convertCurrency, roundMoney } from '../../shared/financeEngine.ts';
import { getInstrumentById } from '../providers/marketDataProvider.ts';
import { evaluateOrderRisk } from './riskGuardian.ts';
import { writeAuditLog } from './auth.ts';

const APPROVAL_TTL_MS = 120 * 1000; // 120 seconds exact-order approval validity

export function computeExactOrderHash(params: {
  portfolioId: string;
  instrumentId: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  orderType: 'MARKET' | 'LIMIT';
  limitPrice: number | null;
  stopLossPrice: number | null;
  currency: string;
  executionMode: 'PAPER_SIMULATED' | 'LIVE_BROKER';
  brokerId: string | null;
}): string {
  const canonical = JSON.stringify({
    portfolioId: params.portfolioId,
    instrumentId: params.instrumentId,
    side: params.side,
    quantity: params.quantity,
    orderType: params.orderType,
    limitPrice: params.limitPrice ?? null,
    stopLossPrice: params.stopLossPrice ?? null,
    currency: params.currency,
    executionMode: params.executionMode,
    brokerId: params.brokerId ?? null,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export function getPortfolioHoldings(db: Database.Database, portfolioId: string): {
  portfolio: { id: string; name: string; baseCurrency: string; cashUsd: number; benchmarkSymbol: string };
  holdings: PortfolioHolding[];
} {
  const port = db.prepare('SELECT * FROM portfolios WHERE id = ?').get(portfolioId) as Record<string, unknown> | undefined;
  if (!port) {
    throw new Error(`Portfolio not found: ${portfolioId}`);
  }

  const rows = db
    .prepare(`
      SELECT h.*, i.symbol, i.canonical_name, i.asset_class, i.sector, i.last_price, i.data_mode
      FROM holdings h
      JOIN instruments i ON i.id = h.instrument_id
      WHERE h.portfolio_id = ? AND h.quantity > 0
      ORDER BY h.updated_at_utc DESC
    `)
    .all(portfolioId) as Array<Record<string, unknown>>;

  const cashUsd = Number(port.cash_usd);
  const prelim = rows.map((r) => {
    const qty = Number(r.quantity);
    const avgCost = Number(r.avg_cost);
    const lastPrice = Number(r.last_price);
    const currency = String(r.currency);
    const marketValueLocal = roundMoney(qty * lastPrice, 2);
    const costValueLocal = roundMoney(qty * avgCost, 2);
    const marketValueBaseUsd = roundMoney(convertCurrency(marketValueLocal, currency, 'USD'), 2);
    const costBaseUsd = roundMoney(convertCurrency(costValueLocal, currency, 'USD'), 2);
    const unrealizedPnlBaseUsd = roundMoney(marketValueBaseUsd - costBaseUsd, 2);
    const unrealizedPnlPct = costBaseUsd > 0 ? roundMoney((unrealizedPnlBaseUsd / costBaseUsd) * 100, 2) : 0;

    return {
      id: String(r.id),
      portfolioId: String(r.portfolio_id),
      instrumentId: String(r.instrument_id),
      symbol: String(r.symbol),
      canonicalName: String(r.canonical_name),
      assetClass: r.asset_class as PortfolioHolding['assetClass'],
      sector: String(r.sector),
      currency,
      quantity: qty,
      avgCost,
      lastPrice,
      marketValueLocal,
      marketValueBaseUsd,
      unrealizedPnlBaseUsd,
      unrealizedPnlPct,
      weightPct: 0,
      dataMode: r.data_mode as PortfolioHolding['dataMode'],
    };
  });

  const totalEqUsd = cashUsd + prelim.reduce((s, h) => s + h.marketValueBaseUsd, 0);
  for (const h of prelim) {
    h.weightPct = totalEqUsd > 0 ? roundMoney((h.marketValueBaseUsd / totalEqUsd) * 100, 2) : 0;
  }

  return {
    portfolio: {
      id: String(port.id),
      name: String(port.name),
      baseCurrency: String(port.base_currency),
      cashUsd,
      benchmarkSymbol: String(port.benchmark_symbol),
    },
    holdings: prelim,
  };
}

/**
 * Steps 1–7 of Division 12 Exact-Order Approval Workflow:
 * Validate instrument, fetch price, compute fees, obtain independent Risk Guardian decision,
 * issue short-lived SHA-256 exact-order approval digest for explicit user confirmation.
 */
export function requestOrderApproval(
  db: Database.Database,
  input: {
    portfolioId: string;
    instrumentId: string;
    side: 'BUY' | 'SELL';
    quantity: number;
    orderType: 'MARKET' | 'LIMIT';
    limitPrice?: number | null;
    stopLossPrice?: number | null;
    executionMode: 'PAPER_SIMULATED' | 'LIVE_BROKER';
    brokerId?: string | null;
    idempotencyKey: string;
    actorId: string;
    actorRole: string;
    requestId: string;
  }
): OrderApproval {
  const instrument = getInstrumentById(db, input.instrumentId);
  if (!instrument) {
    throw new Error(`Instrument not found: ${input.instrumentId}`);
  }
  if (input.quantity <= 0) {
    throw new Error('Quantity must be greater than zero.');
  }

  const orderPrice = input.orderType === 'LIMIT' && input.limitPrice ? input.limitPrice : instrument.lastPrice;
  const { portfolio, holdings } = getPortfolioHoldings(db, input.portfolioId);

  const riskDecision = evaluateOrderRisk(db, {
    portfolioId: portfolio.id,
    instrument,
    side: input.side,
    quantity: input.quantity,
    orderPrice,
    stopLossPrice: input.stopLossPrice ?? null,
    executionMode: input.executionMode,
    idempotencyKey: input.idempotencyKey,
    portfolioCashUsd: portfolio.cashUsd,
    holdings,
  });

  const approvalId = crypto.randomUUID();
  const now = new Date();
  const expiresAtUtc = new Date(now.getTime() + APPROVAL_TTL_MS).toISOString();
  const estimatedNotional = roundMoney(input.quantity * orderPrice, 2);
  const estimatedFees = roundMoney(estimatedNotional * 0.0014, 2);
  const estimatedSlippage = roundMoney(estimatedNotional * 0.0005, 2);

  const exactOrderHash = computeExactOrderHash({
    portfolioId: portfolio.id,
    instrumentId: instrument.id,
    side: input.side,
    quantity: input.quantity,
    orderType: input.orderType,
    limitPrice: input.limitPrice ?? null,
    stopLossPrice: input.stopLossPrice ?? null,
    currency: instrument.currency,
    executionMode: input.executionMode,
    brokerId: input.brokerId ?? null,
  });

  const status: OrderApproval['status'] = !riskDecision.approved
    ? 'REJECTED'
    : input.executionMode === 'LIVE_BROKER'
      ? 'BLOCKED_LIVE_BROKER'
      : 'PENDING_CONFIRMATION';

  const isDuplicateIdempotency = riskDecision.checks.some(
    (c) => c.code === 'DUPLICATE_IDEMPOTENCY_KEY' && !c.passed
  );

  if (!isDuplicateIdempotency) {
    db.prepare(`
      INSERT INTO order_approvals (
        approval_id, idempotency_key, portfolio_id, instrument_id, side, quantity, order_type,
        limit_price, stop_loss_price, currency, execution_mode, broker_id, exact_order_hash,
        estimated_notional, estimated_fees, estimated_slippage, risk_decision_id, expires_at_utc,
        status, created_at_utc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      approvalId,
      input.idempotencyKey,
      portfolio.id,
      instrument.id,
      input.side,
      input.quantity,
      input.orderType,
      input.limitPrice ?? null,
      input.stopLossPrice ?? null,
      instrument.currency,
      input.executionMode,
      input.brokerId ?? null,
      exactOrderHash,
      estimatedNotional,
      estimatedFees,
      estimatedSlippage,
      riskDecision.decisionId,
      expiresAtUtc,
      status,
      now.toISOString()
    );
  }

  writeAuditLog(db, {
    eventType: isDuplicateIdempotency ? 'ORDER_APPROVAL_DUPLICATE_BLOCKED' : 'ORDER_APPROVAL_ISSUED',
    actorId: input.actorId,
    actorRole: input.actorRole,
    entityType: 'ORDER_APPROVAL',
    entityId: approvalId,
    payload: {
      symbol: instrument.symbol,
      side: input.side,
      quantity: input.quantity,
      status,
      exactOrderHash,
      riskApproved: riskDecision.approved,
      duplicateIdempotencyKey: isDuplicateIdempotency,
    },
    requestId: input.requestId,
  });

  return {
    approvalId,
    idempotencyKey: input.idempotencyKey,
    portfolioId: portfolio.id,
    instrumentId: instrument.id,
    symbol: instrument.symbol,
    side: input.side,
    quantity: input.quantity,
    orderType: input.orderType,
    limitPrice: input.limitPrice ?? null,
    stopLossPrice: input.stopLossPrice ?? null,
    currency: instrument.currency,
    executionMode: input.executionMode,
    brokerId: input.brokerId ?? null,
    exactOrderHash,
    estimatedNotional,
    estimatedFees,
    estimatedSlippage,
    riskDecision,
    expiresAtUtc,
    status,
    createdAtUtc: now.toISOString(),
  };
}

/**
 * Steps 8–11 of Exact-Order Workflow:
 * Verify approval exists, Risk Guardian approved it, approval has not expired, and exact order digest matches.
 * Execute atomically in paper simulation (live broker adapters remain deterministically blocked until licensed).
 */
export function executeApprovedOrder(
  db: Database.Database,
  input: {
    approvalId: string;
    exactOrderHash: string;
    actorId: string;
    actorRole: string;
    requestId: string;
    verifyParams?: {
      side?: 'BUY' | 'SELL';
      quantity?: number;
      orderType?: 'MARKET' | 'LIMIT';
      limitPrice?: number | null;
      stopLossPrice?: number | null;
    };
  }
): PaperOrderRecord {
  const approval = db.prepare('SELECT * FROM order_approvals WHERE approval_id = ?').get(input.approvalId) as
    | Record<string, unknown>
    | undefined;

  if (!approval) {
    throw new Error('Order approval record not found.');
  }
  if (String(approval.execution_mode) === 'LIVE_BROKER') {
    throw new Error(
      'Live broker order execution is BLOCKED pending official broker OAuth credentials, licensed real-time exchange feed, and regulatory approval.'
    );
  }
  if (String(approval.status) !== 'PENDING_CONFIRMATION') {
    throw new Error(`Approval cannot be executed in status: ${String(approval.status)}`);
  }
  if (new Date(String(approval.expires_at_utc)).getTime() < Date.now()) {
    db.prepare("UPDATE order_approvals SET status = 'EXPIRED' WHERE approval_id = ?").run(input.approvalId);
    writeAuditLog(db, {
      eventType: 'ORDER_APPROVAL_EXPIRED_OR_MUTATED',
      actorId: input.actorId,
      actorRole: input.actorRole,
      entityType: 'ORDER_APPROVAL',
      entityId: input.approvalId,
      payload: { reason: 'EXPIRED' },
      requestId: input.requestId,
    });
    throw new Error('Order approval expired. Request a fresh Risk Guardian approval.');
  }

  // If caller supplied explicit execution parameters, recompute exact hash to guarantee zero parameter mutation
  let submittedHash = input.exactOrderHash;
  if (input.verifyParams) {
    submittedHash = computeExactOrderHash({
      portfolioId: String(approval.portfolio_id),
      instrumentId: String(approval.instrument_id),
      side: input.verifyParams.side ?? (String(approval.side) as 'BUY' | 'SELL'),
      quantity: input.verifyParams.quantity ?? Number(approval.quantity),
      orderType: input.verifyParams.orderType ?? (String(approval.order_type) as 'MARKET' | 'LIMIT'),
      limitPrice:
        input.verifyParams.limitPrice !== undefined
          ? input.verifyParams.limitPrice
          : approval.limit_price !== null
            ? Number(approval.limit_price)
            : null,
      stopLossPrice:
        input.verifyParams.stopLossPrice !== undefined
          ? input.verifyParams.stopLossPrice
          : approval.stop_loss_price !== null
            ? Number(approval.stop_loss_price)
            : null,
      currency: String(approval.currency),
      executionMode: String(approval.execution_mode) as 'PAPER_SIMULATED' | 'LIVE_BROKER',
      brokerId: approval.broker_id ? String(approval.broker_id) : null,
    });
  }

  if (String(approval.exact_order_hash) !== input.exactOrderHash || String(approval.exact_order_hash) !== submittedHash) {
    db.prepare("UPDATE order_approvals SET status = 'EXPIRED' WHERE approval_id = ?").run(input.approvalId);
    writeAuditLog(db, {
      eventType: 'ORDER_APPROVAL_EXPIRED_OR_MUTATED',
      actorId: input.actorId,
      actorRole: input.actorRole,
      entityType: 'ORDER_APPROVAL',
      entityId: input.approvalId,
      payload: { reason: 'HASH_MISMATCH' },
      requestId: input.requestId,
    });
    throw new Error('Order parameters changed after approval. Re-approval is mandatory.');
  }

  // Verify independent Risk Guardian decision is APPROVED
  const riskRow = db.prepare('SELECT approved FROM risk_decisions WHERE id = ?').get(String(approval.risk_decision_id)) as
    | { approved: number }
    | undefined;
  if (!riskRow || riskRow.approved !== 1) {
    throw new Error('Execution rejected: Independent Risk Guardian did not approve this order.');
  }

  const instrument = getInstrumentById(db, String(approval.instrument_id));
  if (!instrument) throw new Error('Instrument no longer available.');

  const side = String(approval.side) as 'BUY' | 'SELL';
  const quantity = Number(approval.quantity);
  const currency = String(approval.currency);
  const basePrice = approval.limit_price ? Number(approval.limit_price) : instrument.lastPrice;
  const fillPrice = roundMoney(basePrice * (side === 'BUY' ? 1.0005 : 0.9995), 4);
  const notionalLocal = roundMoney(quantity * fillPrice, 2);
  const feesLocal = roundMoney(notionalLocal * 0.0014, 2);
  const slippageLocal = roundMoney(Math.abs(fillPrice - basePrice) * quantity, 2);
  const totalUsdDelta = convertCurrency(notionalLocal + (side === 'BUY' ? feesLocal : -feesLocal), currency, 'USD');

  const orderId = crypto.randomUUID();
  const nowUtc = new Date().toISOString();

  const tx = db.transaction(() => {
    // Atomic single-use CAS transition prevents concurrent or replay double-execution
    const cas = db
      .prepare("UPDATE order_approvals SET status = 'EXECUTED' WHERE approval_id = ? AND status = 'PENDING_CONFIRMATION'")
      .run(input.approvalId);
    if (cas.changes !== 1) {
      throw new Error('Approval already consumed or invalid under concurrent execution check.');
    }

    db.prepare(`
      INSERT INTO paper_orders (
        id, approval_id, idempotency_key, portfolio_id, instrument_id, side, quantity, filled_quantity,
        order_type, fill_price, fees, slippage_cost, currency, status, risk_decision_id, created_at_utc
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'FILLED_SIMULATED', ?, ?)
    `).run(
      orderId,
      input.approvalId,
      String(approval.idempotency_key),
      String(approval.portfolio_id),
      instrument.id,
      side,
      quantity,
      quantity,
      String(approval.order_type),
      fillPrice,
      feesLocal,
      slippageLocal,
      currency,
      String(approval.risk_decision_id),
      nowUtc
    );

    const existing = db
      .prepare('SELECT id, quantity, avg_cost FROM holdings WHERE portfolio_id = ? AND instrument_id = ?')
      .get(String(approval.portfolio_id), instrument.id) as
      | { id: string; quantity: number; avg_cost: number }
      | undefined;

    if (side === 'BUY') {
      const portRow = db.prepare('SELECT cash_usd FROM portfolios WHERE id = ?').get(String(approval.portfolio_id)) as
        | { cash_usd: number }
        | undefined;
      if (!portRow || portRow.cash_usd < totalUsdDelta) {
        throw new Error('Insufficient cash reserve during atomic settlement transaction.');
      }

      db.prepare('UPDATE portfolios SET cash_usd = cash_usd - ? WHERE id = ?').run(
        totalUsdDelta,
        String(approval.portfolio_id)
      );
      if (existing) {
        const nextQty = roundMoney(existing.quantity + quantity, 4);
        const nextAvg = roundMoney((existing.quantity * existing.avg_cost + quantity * fillPrice) / nextQty, 4);
        db.prepare('UPDATE holdings SET quantity = ?, avg_cost = ?, updated_at_utc = ? WHERE id = ?').run(
          nextQty,
          nextAvg,
          nowUtc,
          existing.id
        );
      } else {
        db.prepare(`
          INSERT INTO holdings (id, portfolio_id, instrument_id, quantity, avg_cost, currency, updated_at_utc)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(crypto.randomUUID(), String(approval.portfolio_id), instrument.id, quantity, fillPrice, currency, nowUtc);
      }

      db.prepare(`
        INSERT INTO tax_lots (id, portfolio_id, instrument_id, acquired_date, quantity, cost_basis_per_unit, currency, jurisdiction, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')
      `).run(
        crypto.randomUUID(),
        String(approval.portfolio_id),
        instrument.id,
        nowUtc.slice(0, 10),
        quantity,
        fillPrice,
        currency,
        currency === 'INR' ? 'INDIA_FY2025_26' : 'US_FEDERAL_2025'
      );
    } else {
      if (!existing || existing.quantity < quantity) {
        throw new Error('Insufficient holding quantity during atomic sell settlement.');
      }
      db.prepare('UPDATE portfolios SET cash_usd = cash_usd + ? WHERE id = ?').run(
        totalUsdDelta,
        String(approval.portfolio_id)
      );
      const nextQty = Math.max(0, roundMoney(existing.quantity - quantity, 4));
      db.prepare('UPDATE holdings SET quantity = ?, updated_at_utc = ? WHERE id = ?').run(
        nextQty,
        nowUtc,
        existing.id
      );
    }

    writeAuditLog(db, {
      eventType: 'PAPER_ORDER_FILLED',
      actorId: input.actorId,
      actorRole: input.actorRole,
      entityType: 'PAPER_ORDER',
      entityId: orderId,
      payload: {
        approvalId: input.approvalId,
        symbol: instrument.symbol,
        side,
        quantity,
        fillPrice,
        feesLocal,
        currency,
      },
      requestId: input.requestId,
    });
  });

  tx();

  return {
    id: orderId,
    approvalId: input.approvalId,
    idempotencyKey: String(approval.idempotency_key),
    portfolioId: String(approval.portfolio_id),
    instrumentId: instrument.id,
    symbol: instrument.symbol,
    side,
    quantity,
    filledQuantity: quantity,
    orderType: String(approval.order_type),
    fillPrice,
    fees: feesLocal,
    slippageCost: slippageLocal,
    currency,
    status: 'FILLED_SIMULATED',
    riskDecisionId: String(approval.risk_decision_id),
    createdAtUtc: nowUtc,
  };
}

/**
 * Broker timeout safety state machine:
 * If a broker submission times out after transmission, NEVER auto-retry without reconciling broker state.
 * Immediately locks the approval and enqueues an idempotency-keyed reconciliation ticket.
 */
export function recordBrokerTimeoutForReconciliation(
  db: Database.Database,
  params: {
    approvalId: string;
    brokerId: string;
    timeoutError: string;
    actorId: string;
    actorRole: string;
    requestId: string;
  }
): {
  reconciliationId: string;
  idempotencyKey: string;
  state: 'TIMEOUT_RECONCILIATION_REQUIRED';
  autoRetryPermitted: false;
} {
  const approval = db.prepare('SELECT * FROM order_approvals WHERE approval_id = ?').get(params.approvalId) as
    | Record<string, unknown>
    | undefined;
  if (!approval) {
    throw new Error('Approval record not found for timeout reconciliation.');
  }

  const reconciliationId = crypto.randomUUID();
  const nowUtc = new Date().toISOString();
  const idempotencyKey = String(approval.idempotency_key);

  const tx = db.transaction(() => {
    // Prevent reuse or blind retry of the timed-out approval
    db.prepare("UPDATE order_approvals SET status = 'EXPIRED' WHERE approval_id = ?").run(params.approvalId);
    db.prepare(`
      INSERT INTO broker_reconciliation_queue (
        id, approval_id, idempotency_key, broker_id, broker_order_ref, state, attempts, last_error, created_at_utc, updated_at_utc
      ) VALUES (?, ?, ?, ?, NULL, 'TIMEOUT_RECONCILIATION_REQUIRED', 1, ?, ?, ?)
    `).run(reconciliationId, params.approvalId, idempotencyKey, params.brokerId, params.timeoutError, nowUtc, nowUtc);

    writeAuditLog(db, {
      eventType: 'BROKER_TIMEOUT_QUEUED_FOR_RECONCILIATION',
      actorId: params.actorId,
      actorRole: params.actorRole,
      entityType: 'BROKER_RECONCILIATION',
      entityId: reconciliationId,
      payload: {
        approvalId: params.approvalId,
        idempotencyKey,
        brokerId: params.brokerId,
        autoRetryPermitted: false,
      },
      requestId: params.requestId,
    });
  });

  tx();

  return {
    reconciliationId,
    idempotencyKey,
    state: 'TIMEOUT_RECONCILIATION_REQUIRED',
    autoRetryPermitted: false,
  };
}

export function reconcileBrokerTimeoutOrder(
  db: Database.Database,
  params: {
    idempotencyKey: string;
    brokerObservedState: 'FILLED' | 'REJECTED' | 'NOT_FOUND';
    brokerOrderRef: string | null;
    actorId: string;
    actorRole: string;
    requestId: string;
  }
): {
  idempotencyKey: string;
  finalState: 'RECONCILED_FILLED' | 'RECONCILED_REJECTED' | 'RECONCILED_NOT_FOUND';
  brokerOrderRef: string | null;
  safeToSubmitNewOrder: boolean;
} {
  const row = db
    .prepare('SELECT * FROM broker_reconciliation_queue WHERE idempotency_key = ?')
    .get(params.idempotencyKey) as Record<string, unknown> | undefined;
  if (!row) {
    throw new Error(`No reconciliation ticket found for idempotencyKey: ${params.idempotencyKey}`);
  }

  const finalState =
    params.brokerObservedState === 'FILLED'
      ? 'RECONCILED_FILLED'
      : params.brokerObservedState === 'REJECTED'
        ? 'RECONCILED_REJECTED'
        : 'RECONCILED_NOT_FOUND';

  const nowUtc = new Date().toISOString();
  db.prepare(`
    UPDATE broker_reconciliation_queue
    SET state = ?, broker_order_ref = ?, attempts = attempts + 1, updated_at_utc = ?
    WHERE idempotency_key = ?
  `).run(finalState, params.brokerOrderRef, nowUtc, params.idempotencyKey);

  writeAuditLog(db, {
    eventType: 'BROKER_RECONCILIATION_RESOLVED',
    actorId: params.actorId,
    actorRole: params.actorRole,
    entityType: 'BROKER_RECONCILIATION',
    entityId: String(row.id),
    payload: {
      idempotencyKey: params.idempotencyKey,
      finalState,
      brokerOrderRef: params.brokerOrderRef,
    },
    requestId: params.requestId,
  });

  return {
    idempotencyKey: params.idempotencyKey,
    finalState,
    brokerOrderRef: params.brokerOrderRef,
    safeToSubmitNewOrder: finalState === 'RECONCILED_NOT_FOUND',
  };
}

export function listPaperOrders(db: Database.Database, limit = 40): PaperOrderRecord[] {
  const rows = db
    .prepare(`
      SELECT po.*, i.symbol
      FROM paper_orders po
      JOIN instruments i ON i.id = po.instrument_id
      ORDER BY po.created_at_utc DESC
      LIMIT ?
    `)
    .all(limit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    approvalId: String(r.approval_id),
    idempotencyKey: String(r.idempotency_key),
    portfolioId: String(r.portfolio_id),
    instrumentId: String(r.instrument_id),
    symbol: String(r.symbol),
    side: r.side as 'BUY' | 'SELL',
    quantity: Number(r.quantity),
    filledQuantity: Number(r.filled_quantity),
    orderType: String(r.order_type),
    fillPrice: Number(r.fill_price),
    fees: Number(r.fees),
    slippageCost: Number(r.slippage_cost),
    currency: String(r.currency),
    status: String(r.status),
    riskDecisionId: String(r.risk_decision_id),
    createdAtUtc: String(r.created_at_utc),
  }));
}
