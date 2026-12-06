import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {
  Instrument,
  PortfolioHolding,
  RiskCheckItem,
  RiskEvaluationResult,
  RiskRules,
} from '../../shared/types.ts';
import { convertCurrency, roundMoney } from '../../shared/financeEngine.ts';
import { writeAuditLog } from './auth.ts';
import { incrementMetric } from './observability.ts';

/**
 * Independent Capital Protection — Risk Guardian Subsystem.
 * Deterministic, isolated, fail-closed. No LLM agent can modify rules or bypass vetoes.
 */

export function getRiskRules(db: Database.Database): RiskRules {
  const row = db.prepare("SELECT * FROM risk_rules WHERE id = 'default-risk-guardian'").get() as Record<string, unknown>;
  return {
    id: String(row.id),
    maxTradeRiskPct: Number(row.max_trade_risk_pct),
    dailyLossLimitPct: Number(row.daily_loss_limit_pct),
    maxDrawdownPct: Number(row.max_drawdown_pct),
    maxPositionPct: Number(row.max_position_pct),
    maxSectorPct: Number(row.max_sector_pct),
    maxAssetClassPct: Number(row.max_asset_class_pct),
    maxCurrencyExposurePct: Number(row.max_currency_exposure_pct),
    maxAdvParticipationPct: Number(row.max_adv_participation_pct),
    maxDataAgeSeconds: Number(row.max_data_age_seconds),
    killSwitchActive: Boolean(row.kill_switch_active),
    capitalPreservationMode: Boolean(row.capital_preservation_mode),
    allowDerivativesLive: Boolean(row.allow_derivatives_live),
    updatedBy: String(row.updated_by),
    updatedAtUtc: String(row.updated_at_utc),
  };
}

export function updateRiskRules(
  db: Database.Database,
  updates: Partial<Omit<RiskRules, 'id' | 'updatedBy' | 'updatedAtUtc'>>,
  actor: { id: string; role: string; requestId: string }
): RiskRules {
  const before = getRiskRules(db);
  const next: RiskRules = {
    ...before,
    ...updates,
    updatedBy: actor.id,
    updatedAtUtc: new Date().toISOString(),
  };

  db.prepare(`
    UPDATE risk_rules SET
      max_trade_risk_pct = ?,
      daily_loss_limit_pct = ?,
      max_drawdown_pct = ?,
      max_position_pct = ?,
      max_sector_pct = ?,
      max_asset_class_pct = ?,
      max_currency_exposure_pct = ?,
      max_adv_participation_pct = ?,
      max_data_age_seconds = ?,
      kill_switch_active = ?,
      capital_preservation_mode = ?,
      allow_derivatives_live = ?,
      updated_by = ?,
      updated_at_utc = ?
    WHERE id = 'default-risk-guardian'
  `).run(
    next.maxTradeRiskPct,
    next.dailyLossLimitPct,
    next.maxDrawdownPct,
    next.maxPositionPct,
    next.maxSectorPct,
    next.maxAssetClassPct,
    next.maxCurrencyExposurePct,
    next.maxAdvParticipationPct,
    next.maxDataAgeSeconds,
    next.killSwitchActive ? 1 : 0,
    next.capitalPreservationMode ? 1 : 0,
    next.allowDerivativesLive ? 1 : 0,
    next.updatedBy,
    next.updatedAtUtc
  );

  writeAuditLog(db, {
    eventType: before.killSwitchActive !== next.killSwitchActive ? 'RISK_KILL_SWITCH_TOGGLED' : 'RISK_RULE_UPDATED',
    actorId: actor.id,
    actorRole: actor.role,
    entityType: 'RISK_RULES',
    entityId: 'default-risk-guardian',
    payload: { before, after: next },
    requestId: actor.requestId,
  });

  return next;
}

export interface RiskOrderProposal {
  portfolioId: string;
  instrument: Instrument;
  side: 'BUY' | 'SELL';
  quantity: number;
  orderPrice: number;
  stopLossPrice: number | null;
  executionMode: 'PAPER_SIMULATED' | 'LIVE_BROKER';
  idempotencyKey: string;
  portfolioCashUsd: number;
  holdings: PortfolioHolding[];
  simulatedDailyPnlPct?: number;
  simulatedCurrentDrawdownPct?: number;
}

export function evaluateOrderRisk(db: Database.Database, proposal: RiskOrderProposal): RiskEvaluationResult {
  const rules = getRiskRules(db);
  const checks: RiskCheckItem[] = [];
  const decisionId = crypto.randomUUID();
  const nowUtc = new Date().toISOString();

  const investedUsd = proposal.holdings.reduce((s, h) => s + h.marketValueBaseUsd, 0);
  const portfolioEquityUsd = Math.max(1, roundMoney(investedUsd + proposal.portfolioCashUsd, 2));

  const orderValueLocal = proposal.quantity * proposal.orderPrice;
  const orderValueUsd = convertCurrency(orderValueLocal, proposal.instrument.currency, 'USD');
  const estimatedFeesUsd = roundMoney(orderValueUsd * 0.0018, 2); // 18 bps blended brokerage + exchange + tax buffer

  // 1. Emergency Kill Switch
  checks.push({
    code: 'KILL_SWITCH_ACTIVE',
    label: 'Emergency Kill Switch',
    passed: !rules.killSwitchActive,
    severity: 'HARD_VETO',
    measuredValue: rules.killSwitchActive ? 'ENGAGED' : 'DISENGAGED',
    thresholdValue: 'DISENGAGED',
    detail: rules.killSwitchActive
      ? 'Global Risk Guardian kill switch is active. All new order approvals are halted.'
      : 'Kill switch disengaged.',
  });

  // 2. Capital Preservation Mode
  const preservationBlocked = rules.capitalPreservationMode && proposal.side === 'BUY';
  checks.push({
    code: 'CAPITAL_PRESERVATION_MODE',
    label: 'Capital Preservation Mode',
    passed: !preservationBlocked,
    severity: 'HARD_VETO',
    measuredValue: rules.capitalPreservationMode ? 'ENABLED' : 'NORMAL',
    thresholdValue: 'BUY orders blocked when active',
    detail: preservationBlocked
      ? 'Capital Preservation Mode blocks new BUY exposure; only risk-reducing SELL orders permitted.'
      : 'Permitted under current capital mode.',
  });

  // 3. Duplicate Order / Idempotency Check
  const dup = db
    .prepare('SELECT approval_id FROM order_approvals WHERE idempotency_key = ?')
    .get(proposal.idempotencyKey);
  checks.push({
    code: 'DUPLICATE_IDEMPOTENCY_KEY',
    label: 'Duplicate Order Prevention',
    passed: !dup,
    severity: 'HARD_VETO',
    measuredValue: dup ? 'DUPLICATE_DETECTED' : 'UNIQUE',
    thresholdValue: 'UNIQUE',
    detail: dup ? 'Idempotency key already used for an existing order approval.' : 'Idempotency key verified unique.',
  });

  // 4. Data Freshness & Live Licensing Gate
  const liveDataBlocked =
    proposal.executionMode === 'LIVE_BROKER' &&
    (proposal.instrument.dataMode !== 'LIVE_LICENSED' || proposal.instrument.freshnessSeconds > rules.maxDataAgeSeconds);
  checks.push({
    code: 'DATA_FRESHNESS_AND_LICENSE',
    label: 'Market Data Freshness & Provenance',
    passed: !liveDataBlocked,
    severity: 'HARD_VETO',
    measuredValue: `${proposal.instrument.dataMode} (${proposal.instrument.freshnessSeconds}s)`,
    thresholdValue:
      proposal.executionMode === 'LIVE_BROKER'
        ? `LIVE_LICENSED <= ${rules.maxDataAgeSeconds}s`
        : 'PAPER_SIMULATED permitted on reference data',
    detail: liveDataBlocked
      ? 'Live broker execution is deterministically blocked because active market data is simulated or stale.'
      : 'Data provenance verified for requested execution mode.',
  });

  // 5. Derivatives Restriction
  const derivBlocked =
    proposal.instrument.assetClass === 'DERIVATIVE' &&
    proposal.executionMode === 'LIVE_BROKER' &&
    !rules.allowDerivativesLive;
  checks.push({
    code: 'DERIVATIVES_RESTRICTED',
    label: 'Derivatives Governance Gate',
    passed: !derivBlocked,
    severity: 'HARD_VETO',
    measuredValue: `${proposal.instrument.assetClass} / ${proposal.executionMode}`,
    thresholdValue: 'Research & Paper Simulation Only unless explicitly enabled',
    detail: derivBlocked
      ? 'Derivatives live execution is disabled by Risk Guardian policy.'
      : 'Asset class execution policy satisfied.',
  });

  // 6. Insufficient Funds (BUY) or Insufficient Holdings (SELL)
  const existingHolding = proposal.holdings.find((h) => h.instrumentId === proposal.instrument.id);
  const existingQty = existingHolding?.quantity ?? 0;
  if (proposal.side === 'BUY') {
    const requiredCash = orderValueUsd + estimatedFeesUsd;
    const hasFunds = requiredCash <= proposal.portfolioCashUsd;
    checks.push({
      code: 'INSUFFICIENT_FUNDS',
      label: 'Available Cash & Fee Buffer',
      passed: hasFunds,
      severity: 'HARD_VETO',
      measuredValue: `$${roundMoney(requiredCash, 2).toLocaleString()} required`,
      thresholdValue: `$${roundMoney(proposal.portfolioCashUsd, 2).toLocaleString()} available`,
      detail: hasFunds ? 'Sufficient cash reserve including estimated transaction fees.' : 'Order notional plus fees exceeds available cash.',
    });
  } else {
    const hasShares = proposal.quantity <= existingQty;
    checks.push({
      code: 'INSUFFICIENT_HOLDING_QTY',
      label: 'Position Availability (No Uncovered Short)',
      passed: hasShares,
      severity: 'HARD_VETO',
      measuredValue: `${proposal.quantity} requested`,
      thresholdValue: `${existingQty} held`,
      detail: hasShares ? 'Sufficient quantity held for exit.' : 'Sell quantity exceeds current portfolio holding.',
    });
  }

  // 7. Maximum Trade Risk % (Stop-loss distance or 8% fallback gap-risk assumption)
  const stopDistPct =
    proposal.stopLossPrice && proposal.stopLossPrice > 0 && proposal.orderPrice > 0
      ? Math.abs(proposal.orderPrice - proposal.stopLossPrice) / proposal.orderPrice
      : 0.08;
  const riskUsd = orderValueUsd * Math.max(0.01, stopDistPct) + estimatedFeesUsd;
  const tradeRiskPct = roundMoney((riskUsd / portfolioEquityUsd) * 100, 2);
  const riskPassed = proposal.side === 'SELL' || tradeRiskPct <= rules.maxTradeRiskPct;
  checks.push({
    code: 'MAX_TRADE_RISK_PCT',
    label: 'Maximum Single-Trade Risk',
    passed: riskPassed,
    severity: 'HARD_VETO',
    measuredValue: `${tradeRiskPct}% of equity`,
    thresholdValue: `<= ${rules.maxTradeRiskPct}%`,
    detail: riskPassed
      ? 'Estimated stop-loss + fee risk falls within single-trade capital budget.'
      : `Estimated trade risk (${tradeRiskPct}%) exceeds hard limit (${rules.maxTradeRiskPct}%). Reduce quantity or tighten stop.`,
  });

  // 8. Position Concentration Limit
  const currentPosUsd = existingHolding?.marketValueBaseUsd ?? 0;
  const nextPosUsd = proposal.side === 'BUY' ? currentPosUsd + orderValueUsd : Math.max(0, currentPosUsd - orderValueUsd);
  const nextPosPct = roundMoney((nextPosUsd / portfolioEquityUsd) * 100, 2);
  const posPassed = proposal.side === 'SELL' || nextPosPct <= rules.maxPositionPct;
  checks.push({
    code: 'MAX_POSITION_SIZE_PCT',
    label: 'Single-Instrument Concentration',
    passed: posPassed,
    severity: 'HARD_VETO',
    measuredValue: `${nextPosPct}%`,
    thresholdValue: `<= ${rules.maxPositionPct}%`,
    detail: posPassed ? 'Single-instrument exposure within limit.' : `Resulting weight (${nextPosPct}%) breaches ${rules.maxPositionPct}% limit.`,
  });

  // 9. Sector Concentration Limit
  const currentSectorUsd = proposal.holdings
    .filter((h) => h.sector === proposal.instrument.sector)
    .reduce((s, h) => s + h.marketValueBaseUsd, 0);
  const nextSectorUsd = proposal.side === 'BUY' ? currentSectorUsd + orderValueUsd : Math.max(0, currentSectorUsd - orderValueUsd);
  const nextSectorPct = roundMoney((nextSectorUsd / portfolioEquityUsd) * 100, 2);
  const sectorPassed = proposal.side === 'SELL' || nextSectorPct <= rules.maxSectorPct;
  checks.push({
    code: 'SECTOR_CONCENTRATION_PCT',
    label: `Sector Concentration (${proposal.instrument.sector})`,
    passed: sectorPassed,
    severity: 'HARD_VETO',
    measuredValue: `${nextSectorPct}%`,
    thresholdValue: `<= ${rules.maxSectorPct}%`,
    detail: sectorPassed ? 'Sector exposure balanced.' : `Sector exposure (${nextSectorPct}%) exceeds ${rules.maxSectorPct}% ceiling.`,
  });

  // 10. Asset-Class Concentration Limit
  const currentClassUsd = proposal.holdings
    .filter((h) => h.assetClass === proposal.instrument.assetClass)
    .reduce((s, h) => s + h.marketValueBaseUsd, 0);
  const nextClassUsd = proposal.side === 'BUY' ? currentClassUsd + orderValueUsd : Math.max(0, currentClassUsd - orderValueUsd);
  const nextClassPct = roundMoney((nextClassUsd / portfolioEquityUsd) * 100, 2);
  const classPassed = proposal.side === 'SELL' || nextClassPct <= rules.maxAssetClassPct;
  checks.push({
    code: 'ASSET_CLASS_CONCENTRATION_PCT',
    label: `Asset Class Concentration (${proposal.instrument.assetClass})`,
    passed: classPassed,
    severity: 'HARD_VETO',
    measuredValue: `${nextClassPct}%`,
    thresholdValue: `<= ${rules.maxAssetClassPct}%`,
    detail: classPassed ? 'Asset class ceiling respected.' : `Asset class weight (${nextClassPct}%) exceeds ${rules.maxAssetClassPct}%.`,
  });

  // 11. Liquidity / ADV Participation Cap
  const advPct = proposal.instrument.volume20dAvg > 0
    ? roundMoney((proposal.quantity / proposal.instrument.volume20dAvg) * 100, 4)
    : 100;
  const liqPassed = advPct <= rules.maxAdvParticipationPct;
  checks.push({
    code: 'LIQUIDITY_PARTICIPATION_CAP',
    label: '20-Day ADV Liquidity Participation',
    passed: liqPassed,
    severity: 'HARD_VETO',
    measuredValue: `${advPct}% of 20D ADV`,
    thresholdValue: `<= ${rules.maxAdvParticipationPct}%`,
    detail: liqPassed ? 'Order size comfortably executable within market liquidity.' : 'Order size risks severe market impact and partial fills.',
  });

  // 12. Daily Loss Limit & Max Drawdown Circuit Breakers
  const dailyLoss = Math.abs(Math.min(0, proposal.simulatedDailyPnlPct ?? 0));
  const dailyPassed = proposal.side === 'SELL' || dailyLoss < rules.dailyLossLimitPct;
  checks.push({
    code: 'DAILY_LOSS_LIMIT_PCT',
    label: 'Daily Loss Circuit Breaker',
    passed: dailyPassed,
    severity: 'HARD_VETO',
    measuredValue: `-${dailyLoss}%`,
    thresholdValue: `> -${rules.dailyLossLimitPct}%`,
    detail: dailyPassed ? 'Within daily drawdown budget.' : 'Daily loss circuit breaker triggered; new BUY entries locked.',
  });

  const currentDd = Math.abs(Math.min(0, proposal.simulatedCurrentDrawdownPct ?? 0));
  const ddPassed = proposal.side === 'SELL' || currentDd < rules.maxDrawdownPct;
  checks.push({
    code: 'MAX_DRAWDOWN_LIMIT_PCT',
    label: 'Maximum Portfolio Drawdown Guard',
    passed: ddPassed,
    severity: 'HARD_VETO',
    measuredValue: `-${currentDd}%`,
    thresholdValue: `> -${rules.maxDrawdownPct}%`,
    detail: ddPassed ? 'Portfolio drawdown within risk envelope.' : 'Maximum portfolio drawdown breached.',
  });

  // Recommended deterministic max safe quantity
  const maxRiskBudgetUsd = portfolioEquityUsd * (rules.maxTradeRiskPct / 100);
  const maxPosBudgetUsd = Math.max(0, portfolioEquityUsd * (rules.maxPositionPct / 100) - currentPosUsd);
  const unitUsd = convertCurrency(proposal.orderPrice, proposal.instrument.currency, 'USD');
  const maxQtyByRisk = unitUsd > 0 ? Math.floor(maxRiskBudgetUsd / (unitUsd * Math.max(0.01, stopDistPct))) : 0;
  const maxQtyByPos = unitUsd > 0 ? Math.floor(maxPosBudgetUsd / unitUsd) : 0;
  const maxQtyByCash = unitUsd > 0 ? Math.floor((proposal.portfolioCashUsd * 0.995) / unitUsd) : 0;
  const recommendedMaxQty = proposal.side === 'BUY'
    ? Math.max(0, Math.min(maxQtyByRisk, maxQtyByPos, maxQtyByCash))
    : Math.floor(existingQty);

  const hardFailures = checks.filter((c) => !c.passed && c.severity === 'HARD_VETO');
  const approved = hardFailures.length === 0;
  const status = approved ? 'APPROVED' : 'REJECTED';

  db.prepare(`
    INSERT INTO risk_decisions (
      id, portfolio_id, instrument_id, approved, status, recommended_max_qty,
      estimated_order_value_usd, estimated_trade_risk_pct, checks_json, evaluated_at_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    decisionId,
    proposal.portfolioId,
    proposal.instrument.id,
    approved ? 1 : 0,
    status,
    recommendedMaxQty,
    orderValueUsd,
    tradeRiskPct,
    JSON.stringify(checks),
    nowUtc
  );

  if (!approved) {
    incrementMetric('riskVetoesTotal');
    writeAuditLog(db, {
      eventType: 'RISK_DECISION_VETOED',
      actorId: 'RISK_GUARDIAN',
      actorRole: 'SYSTEM_DETERMINISTIC',
      entityType: 'RISK_DECISION',
      entityId: decisionId,
      payload: {
        instrument: proposal.instrument.symbol,
        side: proposal.side,
        quantity: proposal.quantity,
        failedCodes: hardFailures.map((f) => f.code),
      },
      requestId: proposal.idempotencyKey,
    });
  }

  return {
    decisionId,
    approved,
    status,
    recommendedMaxQty,
    estimatedOrderValueUsd: roundMoney(orderValueUsd, 2),
    estimatedFeesUsd,
    estimatedTradeRiskPct: tradeRiskPct,
    checks,
    stopLossCaveat:
      'Stop-loss prices do not guarantee execution at the exact trigger price during overnight gaps, exchange halts, or low-liquidity sessions.',
    evaluatedAtUtc: nowUtc,
  };
}

export function getRecentRiskDecisions(db: Database.Database, limit = 25) {
  const rows = db
    .prepare(`
      SELECT rd.*, i.symbol
      FROM risk_decisions rd
      LEFT JOIN instruments i ON i.id = rd.instrument_id
      ORDER BY rd.evaluated_at_utc DESC
      LIMIT ?
    `)
    .all(limit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    decisionId: String(r.id),
    portfolioId: String(r.portfolio_id),
    instrumentId: String(r.instrument_id),
    symbol: String(r.symbol ?? r.instrument_id),
    approved: Boolean(r.approved),
    status: String(r.status),
    recommendedMaxQty: Number(r.recommended_max_qty),
    estimatedOrderValueUsd: Number(r.estimated_order_value_usd),
    estimatedTradeRiskPct: Number(r.estimated_trade_risk_pct),
    checks: JSON.parse(String(r.checks_json || '[]')) as RiskCheckItem[],
    evaluatedAtUtc: String(r.evaluated_at_utc),
  }));
}
