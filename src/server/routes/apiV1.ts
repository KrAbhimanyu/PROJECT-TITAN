import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import {
  computeBlackScholes,
  computeBondAnalytics,
  computePortfolioSummary,
  computeSIPProjection,
  computeTechnicalIndicators,
  detectBehaviouralRisks,
  estimateCapitalGainsTax,
  REFERENCE_FX_TO_USD,
  runDeterministicBacktest,
  runPortfolioDigitalTwin,
} from '../../shared/financeEngine.ts';
import type { BacktestConfig, QuantModelRecord } from '../../shared/types.ts';
import {
  attachAuthMiddleware,
  bootstrapAdminUser,
  hasAdminUser,
  loginUser,
  requireRole,
  revokeSession,
  writeAuditLog,
  type AuthenticatedRequest,
} from '../services/auth.ts';
import {
  getCorporateActions,
  getFundamentalsPointInTime,
  getInstrumentById,
  getOhlcvPointInTime,
  getProviderHealthStatuses,
  listExchanges,
  listInstruments,
} from '../providers/marketDataProvider.ts';
import {
  getRecentRiskDecisions,
  getRiskRules,
  updateRiskRules,
} from '../services/riskGuardian.ts';
import {
  executeApprovedOrder,
  getPortfolioHoldings,
  listPaperOrders,
  reconcileBrokerTimeoutOrder,
  recordBrokerTimeoutForReconciliation,
  requestOrderApproval,
} from '../services/executionService.ts';
import {
  fetchGroundedNewsMacro,
  listRecentAgentRuns,
  runFinanceCopilot,
  runMultiAgentResearch,
  SPECIALIST_AGENTS,
} from '../services/aiBrain.ts';
import {
  blockAiActorOnProtectedDomain,
  securityHeadersMiddleware,
  strictCorsMiddleware,
} from '../services/securityGuards.ts';
import { auditMarketDataQuality, getProviderReadinessRegistry } from '../services/dataQualityEngine.ts';
import { getAgentExecutionAudit } from '../services/agentContracts.ts';
import { getObservabilitySnapshot, incrementMetric } from '../services/observability.ts';

function envelope<T>(req: Request, data: T, dataMode: 'SIMULATED_RESEARCH' | 'DELAYED_PUBLIC' | 'LIVE_LICENSED' = 'SIMULATED_RESEARCH') {
  const authReq = req as AuthenticatedRequest;
  return {
    requestId: authReq.requestId,
    timestampUtc: new Date().toISOString(),
    dataMode,
    provenanceNote:
      dataMode === 'SIMULATED_RESEARCH'
        ? 'Reference Simulated Research Dataset — Not Live Exchange Market Data. Live broker execution is deterministically locked.'
        : 'Public web-grounded synthesis with citation timestamps — verify primary filings before acting.',
    data,
  };
}

// Lightweight per-IP sliding window rate limiter
function createRateLimiter(maxRequests: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: express.NextFunction) => {
    const ip = req.ip || 'local';
    const now = Date.now();
    const record = hits.get(ip);
    if (!record || record.resetAt < now) {
      hits.set(ip, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    record.count++;
    if (record.count > maxRequests) {
      res.status(429).json({ error: { code: 'RATE_LIMITED', message: 'Too many requests. Please retry shortly.' } });
      return;
    }
    next();
  };
}

export function createApiV1Router(db: Database.Database): express.Router {
  const router = express.Router();
  router.use(securityHeadersMiddleware);
  router.use(strictCorsMiddleware);
  router.use(attachAuthMiddleware(db));
  router.use(createRateLimiter(300, 60_000));

  // Propagate X-Request-Id header and collect runtime HTTP counters
  router.use((req, res, next) => {
    const authReq = req as AuthenticatedRequest;
    res.setHeader('X-Request-Id', authReq.requestId);
    incrementMetric('httpRequestsTotal');
    res.on('finish', () => {
      if (res.statusCode >= 500) {
        incrementMetric('httpErrorsTotal');
      }
    });
    next();
  });

  // 1. Health, Readiness & Observability Metrics
  router.get('/metrics', (req, res) => {
    res.json(envelope(req, getObservabilitySnapshot(db)));
  });

  router.get('/health', (req, res) => {
    const migrations = db.prepare('SELECT version, applied_at_utc FROM schema_migrations ORDER BY version ASC').all();
    const instCount = (db.prepare('SELECT COUNT(*) as c FROM instruments').get() as { c: number }).c;
    const riskRules = getRiskRules(db);
    res.json(
      envelope(req, {
        status: 'HEALTHY',
        service: 'PROJECT TITAN Modular Monolith',
        apiVersion: 'v1',
        database: { engine: 'SQLite WAL (PostgreSQL 16 Schema Parity)', connected: true, migrations },
        instrumentsLoaded: instCount,
        riskGuardian: {
          killSwitchActive: riskRules.killSwitchActive,
          capitalPreservationMode: riskRules.capitalPreservationMode,
        },
        providers: getProviderHealthStatuses(),
      })
    );
  });

  // 2. Authentication & Security
  router.get('/auth/status', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const envManaged = Boolean(process.env.TITAN_ADMIN_PASSCODE?.trim());
    const adminClaimed = hasAdminUser(db);
    res.json(
      envelope(req, {
        authenticated: Boolean(authReq.authUser),
        user: authReq.authUser,
        requiresFirstRunBootstrap: !envManaged && !adminClaimed,
        envPasscodeManaged: envManaged,
      })
    );
  });

  const bootstrapSchema = z.object({
    email: z.string().email(),
    displayName: z.string().min(2).max(80),
    password: z.string().min(8).max(128),
  });

  router.post('/auth/bootstrap', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = bootstrapSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid input' } });
      return;
    }
    try {
      const result = bootstrapAdminUser(db, {
        email: parsed.data.email,
        displayName: parsed.data.displayName,
        password: parsed.data.password,
        requestId: authReq.requestId,
      });
      res.status(201).json(envelope(req, result));
    } catch (err) {
      res.status(409).json({ requestId: authReq.requestId, error: { code: 'BOOTSTRAP_LOCKED', message: err instanceof Error ? err.message : 'Bootstrap failed' } });
    }
  });

  const loginSchema = z.object({
    email: z.string().min(3),
    password: z.string().min(1),
  });

  router.post('/auth/login', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Email and password are required.' } });
      return;
    }
    const session = loginUser(db, {
      email: parsed.data.email,
      password: parsed.data.password,
      requestId: authReq.requestId,
    });
    if (!session) {
      res.status(401).json({ requestId: authReq.requestId, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid workspace credentials.' } });
      return;
    }
    res.json(envelope(req, session));
  });

  router.post('/auth/logout', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const header = req.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      revokeSession(db, header.slice(7).trim(), authReq.requestId);
    }
    res.json(envelope(req, { loggedOut: true }));
  });

  // 3. Global Markets Overview, Instruments & Scanner
  router.get('/markets/overview', (req, res) => {
    const exchanges = listExchanges(db);
    const instruments = listInstruments(db);
    const byAssetClass: Record<string, number> = {};
    for (const inst of instruments) {
      byAssetClass[inst.assetClass] = (byAssetClass[inst.assetClass] ?? 0) + 1;
    }
    const topMovers = [...instruments].sort((a, b) => Math.abs(b.changePct) - Math.abs(a.changePct)).slice(0, 8);
    const riskRadar = instruments
      .map((inst) => {
        const bars = getOhlcvPointInTime(db, inst.id, { limit: 60 });
        const tech = computeTechnicalIndicators(bars);
        return {
          instrumentId: inst.id,
          symbol: inst.symbol,
          canonicalName: inst.canonicalName,
          assetClass: inst.assetClass,
          currency: inst.currency,
          lastPrice: inst.lastPrice,
          changePct: inst.changePct,
          volatilityAnnualizedPct: tech.volatilityAnnualizedPct,
          rsi14: tech.rsi14,
          trendRegime: tech.trendRegime,
        };
      })
      .sort((a, b) => (b.volatilityAnnualizedPct ?? 0) - (a.volatilityAnnualizedPct ?? 0));

    res.json(
      envelope(req, {
        exchanges,
        fxReferenceRatesToUsd: REFERENCE_FX_TO_USD,
        assetClassCounts: byAssetClass,
        topMovers,
        riskRadar: riskRadar.slice(0, 6),
        opportunityRadar: riskRadar.filter((r) => r.trendRegime === 'UPTREND' && (r.rsi14 ?? 50) < 70).slice(0, 6),
        providers: getProviderHealthStatuses(),
      })
    );
  });

  router.get('/markets/readiness', (req, res) => {
    const registry = getProviderReadinessRegistry();
    const sampleInstruments = listInstruments(db).slice(0, 6);
    const dataQualityChecks = sampleInstruments.map((inst) => {
      const bars = getOhlcvPointInTime(db, inst.id, { limit: 60 });
      const corpDates = getCorporateActions(db, inst.id).map((c) => c.exDate);
      return auditMarketDataQuality({
        instrumentId: inst.id,
        bars,
        asOfUtc: inst.asOfUtc,
        maxStaleSeconds: 86400 * 30,
        knownCorporateActionDates: corpDates,
      });
    });
    res.json(envelope(req, { providers: registry, dataQualityChecks }));
  });

  router.get('/instruments', (req, res) => {
    const items = listInstruments(db, {
      assetClass: typeof req.query.assetClass === 'string' ? req.query.assetClass : undefined,
      exchange: typeof req.query.exchange === 'string' ? req.query.exchange : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      currency: typeof req.query.currency === 'string' ? req.query.currency : undefined,
    });
    res.json(envelope(req, { items, total: items.length }));
  });

  router.get('/instruments/:id', (req, res) => {
    const inst = getInstrumentById(db, req.params.id);
    if (!inst) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Instrument not found.' } });
      return;
    }
    const asOfDate = typeof req.query.asOfDate === 'string' ? req.query.asOfDate : undefined;
    const bars = getOhlcvPointInTime(db, inst.id, { asOfDate, limit: 180 });
    const technicals = computeTechnicalIndicators(bars);
    const fundamentals = getFundamentalsPointInTime(db, inst.id, asOfDate ? `${asOfDate}T23:59:59Z` : undefined);
    const corporateActions = getCorporateActions(db, inst.id);

    // Asset-class-specific models (never apply equity formulas indiscriminately)
    let bondAnalytics = null;
    if (inst.assetClass === 'FIXED_INCOME') {
      const m = inst.metadata;
      bondAnalytics = computeBondAnalytics({
        faceValue: Number(m.faceValue ?? 100),
        couponRatePct: Number(m.couponRatePct ?? 5.0),
        yearsToMaturity: Number(m.yearsToMaturity ?? 8),
        marketPrice: inst.lastPrice,
        frequency: Number(m.frequency ?? 2),
      });
    }

    let optionGreeks = null;
    if (inst.assetClass === 'DERIVATIVE') {
      const m = inst.metadata;
      optionGreeks = computeBlackScholes({
        optionType: m.optionType === 'PUT' ? 'PUT' : 'CALL',
        spot: Number(m.underlyingSpot ?? inst.lastPrice),
        strike: Number(m.strike ?? inst.lastPrice),
        timeToExpiryYears: Number(m.timeToExpiryYears ?? 30 / 365),
        riskFreeRatePct: Number(m.riskFreeRatePct ?? 5.0),
        volatilityPct: Number(m.impliedVolPct ?? 18.0),
      });
    }

    const peers = listInstruments(db, { assetClass: inst.assetClass })
      .filter((p) => p.id !== inst.id)
      .slice(0, 4);

    res.json(
      envelope(req, {
        instrument: inst,
        ohlcv: bars,
        technicals,
        fundamentals,
        bondAnalytics,
        optionGreeks,
        corporateActions,
        peers,
      })
    );
  });

  router.get('/scanner', (req, res) => {
    const assetClass = typeof req.query.assetClass === 'string' ? req.query.assetClass : 'ALL';
    const regime = typeof req.query.regime === 'string' ? req.query.regime : 'ALL';
    const maxRsi = req.query.maxRsi ? Number(req.query.maxRsi) : 100;
    const minRsi = req.query.minRsi ? Number(req.query.minRsi) : 0;

    const instruments = listInstruments(db, { assetClass });
    const results = instruments
      .map((inst) => {
        const bars = getOhlcvPointInTime(db, inst.id, { limit: 120 });
        const tech = computeTechnicalIndicators(bars);
        const fund = getFundamentalsPointInTime(db, inst.id);
        return {
          instrument: inst,
          technicals: tech,
          peRatio: fund?.peRatio ?? null,
          roePct: fund?.roePct ?? null,
          dividendYieldPct: fund?.dividendYieldPct ?? null,
          expenseRatioPct: fund?.expenseRatioPct ?? null,
          creditRating: fund?.creditRating ?? null,
        };
      })
      .filter((r) => {
        if (regime !== 'ALL' && r.technicals.trendRegime !== regime) return false;
        const rsi = r.technicals.rsi14 ?? 50;
        if (rsi < minRsi || rsi > maxRsi) return false;
        return true;
      });

    res.json(envelope(req, { items: results, total: results.length }));
  });

  // 4. Global Financial Calendar
  router.get('/calendar', (req, res) => {
    const events = db.prepare('SELECT * FROM economic_events ORDER BY event_date_utc ASC').all();
    const corporateActions = getCorporateActions(db);
    const exchanges = listExchanges(db);
    res.json(envelope(req, { economicEvents: events, corporateActions, exchanges }));
  });

  // 5. TITAN Multi-Agent AI Brain & Knowledge Graph
  router.get('/ai/agents', (req, res) => {
    res.json(
      envelope(req, {
        agents: SPECIALIST_AGENTS,
        recentRuns: listRecentAgentRuns(db, 15),
      })
    );
  });

  router.get('/ai/audit', (req, res) => {
    res.json(envelope(req, { agentAudit: getAgentExecutionAudit() }));
  });

  const aiResearchSchema = z.object({
    instrumentId: z.string().min(1),
    userQuestion: z.string().max(1500).optional(),
  });

  router.post('/ai/research', async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = aiResearchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'instrumentId is required.' } });
      return;
    }
    try {
      const result = await runMultiAgentResearch(db, {
        instrumentId: parsed.data.instrumentId,
        userQuestion: parsed.data.userQuestion,
        requestId: authReq.requestId,
        actorId: authReq.authUser?.id ?? 'workspace-viewer',
        actorRole: authReq.authUser?.role ?? 'VIEWER',
      });
      res.json(envelope(req, result, 'DELAYED_PUBLIC'));
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI research run failed.';
      res.status(503).json({ requestId: authReq.requestId, error: { code: 'AI_PROVIDER_ERROR', message } });
    }
  });

  const newsSchema = z.object({ topic: z.string().min(2).max(200) });
  router.post('/ai/news-briefing', async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = newsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Topic must be 2–200 characters.' } });
      return;
    }
    try {
      const result = await fetchGroundedNewsMacro(parsed.data.topic);
      res.json(envelope(req, result, 'DELAYED_PUBLIC'));
    } catch (err) {
      res.status(503).json({
        requestId: authReq.requestId,
        error: { code: 'AI_PROVIDER_ERROR', message: err instanceof Error ? err.message : 'News synthesis failed.' },
      });
    }
  });

  const copilotSchema = z.object({ question: z.string().min(3).max(1200) });
  router.post('/ai/copilot', async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = copilotSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Question is required.' } });
      return;
    }
    try {
      const { portfolio, holdings } = getPortfolioHoldings(db, 'port-global-core');
      const summary = computePortfolioSummary(holdings, portfolio.cashUsd);
      const goals = db.prepare('SELECT title, target_amount, current_amount, monthly_contribution, currency, target_year FROM financial_goals').all();
      const result = await runFinanceCopilot({
        question: parsed.data.question,
        portfolioContext: summary,
        goalsContext: goals,
      });
      res.json(envelope(req, result, 'DELAYED_PUBLIC'));
    } catch (err) {
      res.status(503).json({
        requestId: authReq.requestId,
        error: { code: 'AI_PROVIDER_ERROR', message: err instanceof Error ? err.message : 'Copilot unavailable.' },
      });
    }
  });

  router.get('/knowledge-graph', (req, res) => {
    const entities = db.prepare('SELECT * FROM knowledge_graph_entities ORDER BY entity_type ASC, name ASC').all();
    const edges = db
      .prepare(`
        SELECT e.*, s.name as source_name, t.name as target_name
        FROM knowledge_graph_edges e
        JOIN knowledge_graph_entities s ON s.id = e.source_entity_id
        JOIN knowledge_graph_entities t ON t.id = e.target_entity_id
        ORDER BY e.confidence DESC
      `)
      .all();
    res.json(envelope(req, { entities, edges }));
  });

  // 6. Quantitative Prediction Lab, Strategies & Walk-Forward Backtesting
  router.get('/quant/models', (req, res) => {
    const rows = db.prepare('SELECT * FROM quant_models ORDER BY out_of_sample_sharpe DESC').all() as Array<Record<string, unknown>>;
    const models: QuantModelRecord[] = rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      family: String(r.family),
      version: String(r.version),
      targetHorizon: String(r.target_horizon),
      validationMethod: String(r.validation_method),
      mae: Number(r.mae),
      rmse: Number(r.rmse),
      brierScore: Number(r.brier_score),
      calibrationError: Number(r.calibration_error),
      informationCoefficient: Number(r.information_coefficient),
      outOfSampleSharpe: Number(r.out_of_sample_sharpe),
      sortinoRatio: Number(r.sortino_ratio),
      maxDrawdownPct: Number(r.max_drawdown_pct),
      turnoverAnnualPct: Number(r.turnover_annual_pct),
      psiDriftScore: Number(r.psi_drift_score),
      driftStatus: r.drift_status as QuantModelRecord['driftStatus'],
      promotionStatus: r.promotion_status as QuantModelRecord['promotionStatus'],
      approvedBy: r.approved_by ? String(r.approved_by) : null,
      updatedAtUtc: String(r.updated_at_utc),
    }));
    res.json(envelope(req, { models }));
  });

  router.post('/quant/models/:id/promote', requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const model = db.prepare('SELECT * FROM quant_models WHERE id = ?').get(req.params.id) as Record<string, unknown> | undefined;
    if (!model) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Quant model not found.' } });
      return;
    }
    if (Number(model.calibration_error) > 0.08 || Number(model.psi_drift_score) >= 0.2) {
      res.status(422).json({
        requestId: authReq.requestId,
        error: {
          code: 'VALIDATION_GATE_FAILED',
          message: 'Model fails promotion gate: calibration error must be <= 0.08 and PSI drift < 0.20.',
        },
      });
      return;
    }
    const nowUtc = new Date().toISOString();
    db.prepare("UPDATE quant_models SET promotion_status = 'PRODUCTION_APPROVED', approved_by = ?, updated_at_utc = ? WHERE id = ?").run(
      authReq.authUser!.email,
      nowUtc,
      req.params.id
    );
    writeAuditLog(db, {
      eventType: 'MODEL_PROMOTION_APPROVED',
      actorId: authReq.authUser!.id,
      actorRole: authReq.authUser!.role,
      entityType: 'QUANT_MODEL',
      entityId: req.params.id,
      payload: { modelName: model.name, version: model.version },
      requestId: authReq.requestId,
    });
    res.json(envelope(req, { promoted: true, modelId: req.params.id, approvedBy: authReq.authUser!.email }));
  });

  router.get('/strategies', (req, res) => {
    const strategies = db.prepare('SELECT * FROM strategies ORDER BY created_at_utc DESC').all();
    const recentBacktests = db
      .prepare('SELECT id, instrument_id, result_json, created_at_utc FROM backtest_runs ORDER BY created_at_utc DESC LIMIT 10')
      .all()
      .map((r: unknown) => {
        const rec = r as Record<string, unknown>;
        return { id: rec.id, instrumentId: rec.instrument_id, createdAtUtc: rec.created_at_utc, result: JSON.parse(String(rec.result_json)) };
      });
    res.json(envelope(req, { strategies, recentBacktests }));
  });

  const strategyCreateSchema = z.object({
    name: z.string().min(3).max(100),
    strategyType: z.enum(['SMA_CROSSOVER', 'RSI_MEAN_REVERSION', 'BREAKOUT_MOMENTUM']),
    description: z.string().min(5).max(500),
    fastPeriod: z.number().int().min(3).max(50),
    slowPeriod: z.number().int().min(10).max(120),
    positionSizePct: z.number().min(10).max(100),
  });

  router.post('/strategies', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = strategyCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid strategy' } });
      return;
    }
    const id = crypto.randomUUID();
    const nowUtc = new Date().toISOString();
    db.prepare(`
      INSERT INTO strategies (id, name, version, strategy_type, description, params_json, created_by, created_at_utc)
      VALUES (?, ?, 1, ?, ?, ?, ?, ?)
    `).run(
      id,
      parsed.data.name,
      parsed.data.strategyType,
      parsed.data.description,
      JSON.stringify({
        fastPeriod: parsed.data.fastPeriod,
        slowPeriod: parsed.data.slowPeriod,
        positionSizePct: parsed.data.positionSizePct,
      }),
      authReq.authUser?.email ?? 'workspace-researcher',
      nowUtc
    );
    res.status(201).json(envelope(req, { id, ...parsed.data, version: 1, createdAtUtc: nowUtc }));
  });

  const backtestSchema = z.object({
    instrumentId: z.string().min(1),
    strategyType: z.enum(['SMA_CROSSOVER', 'RSI_MEAN_REVERSION', 'BREAKOUT_MOMENTUM']),
    fastPeriod: z.number().int().min(3).max(40).default(12),
    slowPeriod: z.number().int().min(10).max(90).default(30),
    initialCapital: z.number().min(1000).max(10_000_000).default(100000),
    positionSizePct: z.number().min(10).max(100).default(80),
    brokerageBps: z.number().min(0).max(100).default(8),
    exchangeTaxBps: z.number().min(0).max(100).default(10),
    slippageBps: z.number().min(0).max(100).default(6),
    spreadBps: z.number().min(0).max(100).default(4),
    maxAdvParticipationPct: z.number().min(0.1).max(10).default(2),
    inSampleSplitPct: z.number().min(40).max(85).default(65),
  });

  router.post('/backtests/run', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = backtestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid backtest parameters' } });
      return;
    }
    const inst = getInstrumentById(db, parsed.data.instrumentId);
    if (!inst) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Instrument not found.' } });
      return;
    }
    const bars = getOhlcvPointInTime(db, inst.id, { limit: 180 });
    const runId = crypto.randomUUID();
    try {
      const cfg: BacktestConfig = parsed.data;
      const result = runDeterministicBacktest(bars, inst.symbol, inst.currency, cfg, runId);
      db.prepare(`
        INSERT INTO backtest_runs (id, strategy_id, instrument_id, config_json, result_json, created_at_utc)
        VALUES (?, NULL, ?, ?, ?, ?)
      `).run(runId, inst.id, JSON.stringify(cfg), JSON.stringify(result), new Date().toISOString());
      res.json(envelope(req, result));
    } catch (err) {
      res.status(422).json({ requestId: authReq.requestId, error: { code: 'BACKTEST_ERROR', message: err instanceof Error ? err.message : 'Backtest failed' } });
    }
  });

  // 7. Independent Risk Guardian & Execution Workflow (Strict AI Actor Isolation)
  router.use('/risk', blockAiActorOnProtectedDomain);
  router.use('/orders', blockAiActorOnProtectedDomain);

  router.get('/risk/status', (req, res) => {
    res.json(
      envelope(req, {
        rules: getRiskRules(db),
        recentDecisions: getRecentRiskDecisions(db, 20),
      })
    );
  });

  const riskUpdateSchema = z.object({
    maxTradeRiskPct: z.number().min(0.1).max(10).optional(),
    dailyLossLimitPct: z.number().min(0.5).max(15).optional(),
    maxDrawdownPct: z.number().min(2).max(40).optional(),
    maxPositionPct: z.number().min(2).max(50).optional(),
    maxSectorPct: z.number().min(10).max(80).optional(),
    maxAssetClassPct: z.number().min(20).max(100).optional(),
    maxAdvParticipationPct: z.number().min(0.1).max(10).optional(),
    killSwitchActive: z.boolean().optional(),
    capitalPreservationMode: z.boolean().optional(),
  });

  router.put('/risk/rules', requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = riskUpdateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Invalid risk rule bounds.' } });
      return;
    }
    const updated = updateRiskRules(db, parsed.data, {
      id: authReq.authUser!.id,
      role: authReq.authUser!.role,
      requestId: authReq.requestId,
    });
    res.json(envelope(req, { rules: updated }));
  });

  const killSwitchSchema = z.object({
    killSwitchActive: z.boolean().optional(),
    capitalPreservationMode: z.boolean().optional(),
  });

  router.post('/risk/kill-switch', requireRole(['ADMIN', 'ANALYST']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = killSwitchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Invalid toggle payload.' } });
      return;
    }
    const updated = updateRiskRules(db, parsed.data, {
      id: authReq.authUser!.id,
      role: authReq.authUser!.role,
      requestId: authReq.requestId,
    });
    res.json(envelope(req, { rules: updated }));
  });

  const approveOrderSchema = z.object({
    portfolioId: z.string().default('port-global-core'),
    instrumentId: z.string().min(1),
    side: z.enum(['BUY', 'SELL']),
    quantity: z.number().positive(),
    orderType: z.enum(['MARKET', 'LIMIT']).default('MARKET'),
    limitPrice: z.number().positive().nullable().optional(),
    stopLossPrice: z.number().positive().nullable().optional(),
    executionMode: z.enum(['PAPER_SIMULATED', 'LIVE_BROKER']).default('PAPER_SIMULATED'),
    brokerId: z.string().nullable().optional(),
    idempotencyKey: z.string().min(6).max(120),
  });

  router.post('/orders/approve', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = approveOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid order parameters' } });
      return;
    }
    try {
      const approval = requestOrderApproval(db, {
        ...parsed.data,
        actorId: authReq.authUser?.id ?? 'paper-trader',
        actorRole: authReq.authUser?.role ?? 'VIEWER',
        requestId: authReq.requestId,
      });
      res.json(envelope(req, approval));
    } catch (err) {
      res.status(422).json({ requestId: authReq.requestId, error: { code: 'ORDER_APPROVAL_FAILED', message: err instanceof Error ? err.message : 'Approval error' } });
    }
  });

  const executeOrderSchema = z.object({
    approvalId: z.string().min(1),
    exactOrderHash: z.string().min(32),
    verifyParams: z
      .object({
        side: z.enum(['BUY', 'SELL']).optional(),
        quantity: z.number().positive().optional(),
        orderType: z.enum(['MARKET', 'LIMIT']).optional(),
        limitPrice: z.number().positive().nullable().optional(),
        stopLossPrice: z.number().positive().nullable().optional(),
      })
      .optional(),
  });

  router.post('/orders/execute', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = executeOrderSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'approvalId and exactOrderHash are required.' } });
      return;
    }
    try {
      const order = executeApprovedOrder(db, {
        approvalId: parsed.data.approvalId,
        exactOrderHash: parsed.data.exactOrderHash,
        verifyParams: parsed.data.verifyParams,
        actorId: authReq.authUser?.id ?? 'paper-trader',
        actorRole: authReq.authUser?.role ?? 'VIEWER',
        requestId: authReq.requestId,
      });
      res.status(201).json(envelope(req, order));
    } catch (err) {
      res.status(422).json({ requestId: authReq.requestId, error: { code: 'EXECUTION_REJECTED', message: err instanceof Error ? err.message : 'Order execution rejected' } });
    }
  });

  const reconcileTimeoutSchema = z.object({
    action: z.enum(['RECORD_TIMEOUT', 'RESOLVE']),
    approvalId: z.string().optional(),
    brokerId: z.string().optional(),
    timeoutError: z.string().optional(),
    idempotencyKey: z.string().optional(),
    brokerObservedState: z.enum(['FILLED', 'REJECTED', 'NOT_FOUND']).optional(),
    brokerOrderRef: z.string().nullable().optional(),
  });

  router.post('/orders/reconcile-timeout', requireRole(['ADMIN', 'ANALYST']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = reconcileTimeoutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Invalid reconciliation request.' } });
      return;
    }
    try {
      if (parsed.data.action === 'RECORD_TIMEOUT') {
        if (!parsed.data.approvalId || !parsed.data.brokerId) {
          res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'approvalId and brokerId required.' } });
          return;
        }
        const ticket = recordBrokerTimeoutForReconciliation(db, {
          approvalId: parsed.data.approvalId,
          brokerId: parsed.data.brokerId,
          timeoutError: parsed.data.timeoutError ?? 'Broker gateway timeout after order submission',
          actorId: authReq.authUser!.id,
          actorRole: authReq.authUser!.role,
          requestId: authReq.requestId,
        });
        res.status(201).json(envelope(req, ticket));
        return;
      }
      if (!parsed.data.idempotencyKey || !parsed.data.brokerObservedState) {
        res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'idempotencyKey and brokerObservedState required.' } });
        return;
      }
      const resolved = reconcileBrokerTimeoutOrder(db, {
        idempotencyKey: parsed.data.idempotencyKey,
        brokerObservedState: parsed.data.brokerObservedState,
        brokerOrderRef: parsed.data.brokerOrderRef ?? null,
        actorId: authReq.authUser!.id,
        actorRole: authReq.authUser!.role,
        requestId: authReq.requestId,
      });
      res.json(envelope(req, resolved));
    } catch (err) {
      res.status(422).json({ requestId: authReq.requestId, error: { code: 'RECONCILIATION_ERROR', message: err instanceof Error ? err.message : 'Reconciliation failed' } });
    }
  });

  router.get('/orders', (req, res) => {
    res.json(envelope(req, { orders: listPaperOrders(db, 50) }));
  });

  // 8. Portfolio & Digital Twin
  router.get('/portfolios', (req, res) => {
    const { portfolio, holdings } = getPortfolioHoldings(db, 'port-global-core');
    const summary = computePortfolioSummary(holdings, portfolio.cashUsd);
    const digitalTwin = runPortfolioDigitalTwin(holdings, portfolio.cashUsd);
    const taxLots = db
      .prepare(`
        SELECT tl.*, i.symbol, i.last_price
        FROM tax_lots tl
        JOIN instruments i ON i.id = tl.instrument_id
        WHERE tl.portfolio_id = ?
        ORDER BY tl.acquired_date ASC
      `)
      .all(portfolio.id);

    res.json(envelope(req, { portfolio, holdings, summary, digitalTwin, taxLots }));
  });

  // 9. Funds, SIPs, Bonds, Wealth Planning, Tax & Journal
  router.get('/wealth/overview', (req, res) => {
    const fundsAndBonds = listInstruments(db).filter((i) =>
      ['FUND_REAL_ASSET', 'FIXED_INCOME'].includes(i.assetClass)
    );
    const goals = db.prepare('SELECT * FROM financial_goals ORDER BY target_year ASC').all();
    const sips = db
      .prepare(`
        SELECT s.*, i.symbol, i.canonical_name
        FROM sips s
        JOIN instruments i ON i.id = s.instrument_id
        ORDER BY s.created_at_utc DESC
      `)
      .all();
    const journal = db
      .prepare('SELECT * FROM investment_journal ORDER BY created_at_utc DESC LIMIT 40')
      .all() as Array<Record<string, unknown>>;

    const behaviouralWarnings = detectBehaviouralRisks(
      journal.map((j) => ({
        createdAtUtc: String(j.created_at_utc),
        outcomePnl: j.outcome_pnl !== null ? Number(j.outcome_pnl) : null,
        emotionTag: String(j.emotion_tag),
      }))
    );

    const indiaTaxEstimate = estimateCapitalGainsTax({
      jurisdiction: 'INDIA_FY2025_26',
      realizedShortTermGain: 85000,
      realizedLongTermGain: 290000,
      currency: 'INR',
    });

    const usTaxEstimate = estimateCapitalGainsTax({
      jurisdiction: 'US_FEDERAL_2026',
      realizedShortTermGain: 3200,
      realizedLongTermGain: 8400,
      currency: 'USD',
    });

    res.json(
      envelope(req, {
        fundsAndBonds,
        goals,
        sips,
        journal,
        behaviouralWarnings,
        taxEstimates: { india: indiaTaxEstimate, us: usTaxEstimate },
      })
    );
  });

  const sipSimSchema = z.object({
    monthlyContribution: z.number().min(50).max(5_000_000),
    expectedAnnualReturnPct: z.number().min(1).max(30),
    annualInflationPct: z.number().min(0).max(15),
    years: z.number().int().min(1).max(40),
    annualStepUpPct: z.number().min(0).max(25).default(10),
  });

  router.post('/wealth/sip-simulate', (req, res) => {
    const parsed = sipSimSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid SIP parameters.' } });
      return;
    }
    res.json(envelope(req, computeSIPProjection(parsed.data)));
  });

  const taxSimSchema = z.object({
    jurisdiction: z.enum([
      'INDIA_FY2024_25',
      'INDIA_FY2025_26',
      'INDIA_FY2026_27',
      'US_FEDERAL_2025',
      'US_FEDERAL_2026',
    ]),
    realizedShortTermGain: z.number(),
    realizedLongTermGain: z.number(),
    currency: z.string().min(3).max(3),
    filingStatus: z.enum(['SINGLE', 'MARRIED_FILING_JOINTLY', 'HEAD_OF_HOUSEHOLD']).optional(),
    taxableOrdinaryIncome: z.number().min(0).optional(),
  });

  router.post('/wealth/tax-estimate', (req, res) => {
    const parsed = taxSimSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid tax estimator payload.' } });
      return;
    }
    res.json(envelope(req, estimateCapitalGainsTax(parsed.data)));
  });

  const goalCreateSchema = z.object({
    title: z.string().min(3).max(120),
    targetAmount: z.number().positive(),
    currentAmount: z.number().min(0),
    monthlyContribution: z.number().min(0),
    currency: z.enum(['USD', 'INR', 'EUR', 'GBP']),
    targetYear: z.number().int().min(2027).max(2075),
    expectedReturnPct: z.number().min(1).max(20),
    inflationPct: z.number().min(0).max(12),
  });

  router.post('/wealth/goals', (req, res) => {
    const parsed = goalCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid goal' } });
      return;
    }
    const id = crypto.randomUUID();
    const nowUtc = new Date().toISOString();
    db.prepare(`
      INSERT INTO financial_goals (id, user_id, title, target_amount, current_amount, monthly_contribution, currency, target_year, expected_return_pct, inflation_pct, created_at_utc)
      VALUES (?, 'workspace-default', ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      parsed.data.title,
      parsed.data.targetAmount,
      parsed.data.currentAmount,
      parsed.data.monthlyContribution,
      parsed.data.currency,
      parsed.data.targetYear,
      parsed.data.expectedReturnPct,
      parsed.data.inflationPct,
      nowUtc
    );
    res.status(201).json(envelope(req, { id, ...parsed.data, createdAtUtc: nowUtc }));
  });

  const journalCreateSchema = z.object({
    instrumentSymbol: z.string().min(1).max(24),
    thesis: z.string().min(5).max(800),
    decisionType: z.enum(['BUY_RESEARCH', 'SELL_RESEARCH', 'WAIT', 'POST_MORTEM']),
    emotionTag: z.enum(['CALM', 'DISCIPLINED', 'CAUTIOUS', 'FOMO', 'ANXIOUS', 'REVENGE', 'IMPULSIVE']),
    outcomePnl: z.number().nullable().optional(),
    lessonsLearned: z.string().min(3).max(600),
  });

  router.post('/wealth/journal', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = journalCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid journal entry' } });
      return;
    }
    const id = crypto.randomUUID();
    const nowUtc = new Date().toISOString();
    db.prepare(`
      INSERT INTO investment_journal (id, user_id, instrument_symbol, thesis, decision_type, emotion_tag, outcome_pnl, lessons_learned, created_at_utc)
      VALUES (?, 'workspace-default', ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      parsed.data.instrumentSymbol.toUpperCase(),
      parsed.data.thesis,
      parsed.data.decisionType,
      parsed.data.emotionTag,
      parsed.data.outcomePnl ?? null,
      parsed.data.lessonsLearned,
      nowUtc
    );
    writeAuditLog(db, {
      eventType: 'JOURNAL_ENTRY_LOGGED',
      actorId: authReq.authUser?.id ?? 'workspace-user',
      actorRole: authReq.authUser?.role ?? 'VIEWER',
      entityType: 'INVESTMENT_JOURNAL',
      entityId: id,
      payload: { symbol: parsed.data.instrumentSymbol, emotion: parsed.data.emotionTag },
      requestId: authReq.requestId,
    });
    res.status(201).json(envelope(req, { id, ...parsed.data, createdAtUtc: nowUtc }));
  });

  // 10. Brokers, Alerts, Governance, Audit Logs & Docs Registry
  router.get('/brokers', (req, res) => {
    const brokers = db.prepare('SELECT * FROM broker_connections ORDER BY id ASC').all();
    res.json(envelope(req, { brokers }));
  });

  const alertSchema = z.object({
    instrumentSymbol: z.string().min(1).max(24),
    conditionText: z.string().min(4).max(240),
    severity: z.enum(['LOW', 'MEDIUM', 'HIGH']),
  });

  router.post('/alerts', (req, res) => {
    const parsed = alertSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid alert fields.' } });
      return;
    }
    const id = crypto.randomUUID();
    const nowUtc = new Date().toISOString();
    db.prepare(`
      INSERT INTO alerts (id, user_id, instrument_symbol, condition_text, severity, status, created_at_utc)
      VALUES (?, 'workspace-default', ?, ?, ?, 'ACTIVE', ?)
    `).run(id, parsed.data.instrumentSymbol.toUpperCase(), parsed.data.conditionText, parsed.data.severity, nowUtc);
    res.status(201).json(envelope(req, { id, ...parsed.data, status: 'ACTIVE', createdAtUtc: nowUtc }));
  });

  router.get('/governance/overview', (req, res) => {
    const alerts = db.prepare('SELECT * FROM alerts ORDER BY created_at_utc DESC').all();
    const entitlements = db.prepare('SELECT * FROM entitlements ORDER BY monthly_price_usd ASC').all();
    const incidents = db.prepare('SELECT * FROM incidents ORDER BY created_at_utc DESC').all();
    const auditLogs = db.prepare('SELECT * FROM audit_logs ORDER BY created_at_utc DESC LIMIT 40').all();
    const brokers = db.prepare('SELECT * FROM broker_connections ORDER BY id ASC').all();
    const providers = getProviderHealthStatuses();

    const docsDir = path.resolve(process.cwd(), 'docs');
    const docsList: Array<{ path: string; sizeBytes: number }> = [];
    const walkDocs = (dir: string, relBase = 'docs') => {
      if (!fs.existsSync(dir)) return;
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        const rel = `${relBase}/${entry.name}`;
        if (entry.isDirectory()) walkDocs(full, rel);
        else if (entry.name.endsWith('.md')) docsList.push({ path: rel, sizeBytes: fs.statSync(full).size });
      }
    };
    walkDocs(docsDir);

    res.json(
      envelope(req, {
        alerts,
        entitlements,
        incidents,
        auditLogs,
        brokers,
        providers,
        docsRegistry: docsList.sort((a, b) => a.path.localeCompare(b.path)),
      })
    );
  });

  return router;
}
