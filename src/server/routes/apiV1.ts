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
  registerStandardUser,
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
import {
  computeInstrumentAssetAnalytics,
  evaluateMultiLegOptionStrategy,
  solveImpliedVolatility,
} from '../../shared/multiAssetEngine.ts';
import {
  executeSpecialistAgent,
  SpecialistExecutionRequestSchema,
} from '../services/specialistExecutors.ts';
import { checkAiDailyCostBudget } from '../services/resilience.ts';
import { isCloudSqlConfigured } from '../../db/index.ts';
import { refreshSession } from '../services/auth.ts';
import {
  createBetaInvitation,
  deactivateOrRequestDeletionForUser,
  exportUserAccountData,
  getAdminBetaOverview,
  getBetaConfig,
  getUserAccountProfile,
  listFeatureFlags,
  revokeBetaInvitation,
  submitUserFeedback,
  updateBetaConfig,
  updateFeatureFlag,
  updateFeedbackStatusByAdmin,
  updateUserAccountStatusByAdmin,
  updateUserProfileAndConsent,
} from '../services/betaService.ts';
import {
  createDefaultProviderRegistry,
  enrichInstrumentCanonicalMetadata,
  getProgressiveGlobalCoverageMatrix,
} from '../providers/providerAdapterFramework.ts';
import {
  getBuildMetadata,
  getEnvironmentProfile,
  getLivenessProbe,
  getReadinessProbe,
} from '../services/deploymentConfig.ts';
import {
  getBetaAnalyticsSummary,
  getUserOnboarding,
  recordBetaAnalyticsEvent,
  updateUserOnboarding,
} from '../services/betaProgramService.ts';
import {
  activateProvider,
  buildMarketDataProvenanceView,
  configureProviderEntitlement,
  listProviderEntitlements,
  validateProviderData,
} from '../services/providerActivation.ts';
import {
  getModelGovernanceState,
  listAiEvalRuns,
  listResearchFeedback,
  promoteOrRollbackModel,
  runAiIntelligenceEvaluationSuite,
  submitResearchFeedback,
} from '../services/aiQualityEngine.ts';
import { buildPeerComparisonMatrix } from '../services/researchIntelligence.ts';
import {
  checkFeatureEntitlement,
  getCommercialPlanCatalog,
  getUnitEconomicsSnapshot,
  getUserSubscription,
  getUserUsageSummary,
  recordUsageMeterEvent,
  updateUserSubscription,
} from '../services/commercialService.ts';
import { getSecurityPostureReport } from '../services/securityGuards.ts';
import {
  buildCompanyIntelligenceDossier,
  compareResearchReports,
  exportResearchReportMarkdown,
  generateAndSaveResearchReport,
  getResearchReportById,
  listResearchReports,
  runOpportunityAndRiskRadar,
  type ResearchClassification,
} from '../services/researchIntelligence.ts';
import {
  comparePortfolioAllocations,
  DIGITAL_TWIN_PRESETS,
  runConfigurableDigitalTwinScenario,
} from '../../shared/digitalTwinEngine.ts';
import { evaluateOperationalAlerts, getPublicServiceStatus } from '../services/opsAlerting.ts';
import { assertCriticalDataQualityForAction } from '../services/dataQualityEngine.ts';
import {
  createSecurityFinding,
  listSecurityFindings,
  runPentestReadinessPreflight,
  updateSecurityFindingStatus,
} from '../services/securityAssessmentService.ts';
import {
  clearPilotIncidentStop,
  getLegalComplianceMatrix,
  getMarketDataLicensingMatrix,
  getPilotCohortState,
  getPilotMonitoringDashboard,
  triggerPilotIncidentStop,
} from '../services/betaPilotService.ts';
import {
  executeLiveBackupRestoreDrill,
  getOperationalResilienceCatalog,
  listDrDrillRuns,
} from '../services/operationalResilienceService.ts';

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
        database: {
          engine: 'SQLite WAL (Cloud SQL PostgreSQL Parity)',
          connected: true,
          cloudSqlConfigured: isCloudSqlConfigured(),
          migrations,
        },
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

  // Least-privilege standard user registration (strictly ignores any client-supplied role)
  const registerSchema = z.object({
    email: z.string().email().max(160),
    displayName: z.string().min(2).max(80),
    password: z.string().min(8).max(128),
    inviteCode: z.string().max(40).optional(),
    acceptConsent: z.boolean().optional(),
  });

  router.post('/auth/register', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        requestId: authReq.requestId,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid registration details.' },
      });
      return;
    }
    try {
      const result = registerStandardUser(db, {
        email: parsed.data.email,
        displayName: parsed.data.displayName,
        password: parsed.data.password,
        inviteCode: parsed.data.inviteCode,
        acceptConsent: parsed.data.acceptConsent,
        requestId: authReq.requestId,
      });
      res.status(201).json(envelope(req, result));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Registration failed';
      if (msg === 'EMAIL_ALREADY_REGISTERED') {
        res.status(409).json({
          requestId: authReq.requestId,
          error: { code: 'EMAIL_ALREADY_REGISTERED', message: 'An account with this email already exists.' },
        });
        return;
      }
      if (
        msg === 'BETA_INVITE_REQUIRED' ||
        msg === 'INVALID_OR_EXPIRED_INVITE' ||
        msg === 'INVITE_EMAIL_MISMATCH' ||
        msg === 'BETA_CAPACITY_REACHED' ||
        msg === 'BETA_REGISTRATION_CLOSED'
      ) {
        res.status(403).json({
          requestId: authReq.requestId,
          error: { code: msg, message: `Beta registration policy blocked signup: ${msg}.` },
        });
        return;
      }
      res.status(400).json({
        requestId: authReq.requestId,
        error: { code: 'REGISTRATION_ERROR', message: msg },
      });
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
    try {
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
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.startsWith('ACCOUNT_INACTIVE:')) {
        res.status(403).json({
          requestId: authReq.requestId,
          error: { code: 'ACCOUNT_INACTIVE', message: `Account access is currently ${msg.split(':')[1] ?? 'SUSPENDED'}.` },
        });
        return;
      }
      res.status(401).json({ requestId: authReq.requestId, error: { code: 'INVALID_CREDENTIALS', message: 'Invalid workspace credentials.' } });
    }
  });

  router.post('/auth/refresh', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      res.status(401).json({ requestId: authReq.requestId, error: { code: 'UNAUTHORIZED', message: 'Bearer session token required to refresh.' } });
      return;
    }
    const rotated = refreshSession(db, header.slice(7).trim(), authReq.requestId);
    if (!rotated) {
      res.status(401).json({ requestId: authReq.requestId, error: { code: 'SESSION_EXPIRED_OR_INVALID', message: 'Session cannot be refreshed.' } });
      return;
    }
    res.json(envelope(req, rotated));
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
  let overviewCache: { expiresAt: number; payload: Record<string, unknown> } | null = null;

  router.get('/markets/overview', (req, res) => {
    const nowMs = Date.now();
    if (overviewCache && overviewCache.expiresAt > nowMs) {
      res.json(envelope(req, overviewCache.payload));
      return;
    }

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

    const payload = {
      exchanges,
      fxReferenceRatesToUsd: REFERENCE_FX_TO_USD,
      fxReferenceProvenance: {
        dataStatus: 'SIMULATED_RESEARCH',
        source: 'STATIC_CODE_REFERENCE_TABLE',
        isLiveAuthorized: false,
        lastExternalSyncUtc: null,
        note: 'Static hardcoded FX reference conversion table (REFERENCE_FX_TO_USD) — not live interbank FX quotes.',
      },
      assetClassCounts: byAssetClass,
      topMovers,
      riskRadar: riskRadar.slice(0, 6),
      opportunityRadar: riskRadar.filter((r) => r.trendRegime === 'UPTREND' && (r.rsi14 ?? 50) < 70).slice(0, 6),
      providers: getProviderHealthStatuses(),
    };
    overviewCache = { expiresAt: nowMs + 15_000, payload };

    res.json(envelope(req, payload));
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
        assetAnalytics: computeInstrumentAssetAnalytics(inst, bars, fundamentals),
        corporateActions,
        peers,
      })
    );
  });

  // Asset-class-specific analytics endpoint (Equities, Fixed Income/Credit, FX, Commodities, Derivatives, Funds/ETFs/REITs, Digital Assets)
  router.get('/instruments/:id/asset-analytics', (req, res) => {
    const inst = getInstrumentById(db, req.params.id);
    if (!inst) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Instrument not found.' } });
      return;
    }
    const bars = getOhlcvPointInTime(db, inst.id, { limit: 180 });
    const fundamentals = getFundamentalsPointInTime(db, inst.id);
    const assetAnalytics = computeInstrumentAssetAnalytics(inst, bars, fundamentals);
    res.json(envelope(req, { instrumentId: inst.id, symbol: inst.symbol, ...assetAnalytics }));
  });

  const impliedVolSchema = z.object({
    optionType: z.enum(['CALL', 'PUT']),
    marketPrice: z.number().positive(),
    spot: z.number().positive(),
    strike: z.number().positive(),
    timeToExpiryYears: z.number().positive().max(10),
    riskFreeRatePct: z.number().min(-5).max(30),
  });

  router.post('/derivatives/implied-vol', (req, res) => {
    const parsed = impliedVolSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid option pricing input.' } });
      return;
    }
    try {
      res.json(envelope(req, solveImpliedVolatility(parsed.data)));
    } catch (err) {
      res.status(422).json({ error: { code: 'DERIVATIVE_MATH_ERROR', message: err instanceof Error ? err.message : 'IV solve failed.' } });
    }
  });

  const multiLegSchema = z.object({
    spot: z.number().positive(),
    riskFreeRatePct: z.number().min(-5).max(30),
    legs: z
      .array(
        z.object({
          optionType: z.enum(['CALL', 'PUT']),
          action: z.enum(['BUY', 'SELL']),
          strike: z.number().positive(),
          contracts: z.number().int().positive().max(1000),
          lotSize: z.number().int().positive().max(10000),
          timeToExpiryYears: z.number().positive().max(10),
          volatilityPct: z.number().positive().max(300),
        })
      )
      .min(1)
      .max(6),
  });

  router.post('/derivatives/strategy-evaluate', (req, res) => {
    const parsed = multiLegSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid multi-leg option strategy payload.' } });
      return;
    }
    res.json(envelope(req, evaluateMultiLegOptionStrategy(parsed.data)));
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

  router.post('/ai/specialist/:agentId', (req, res) => {
    const authReq = req as unknown as AuthenticatedRequest;
    const validIds = ['agent-06', 'agent-08', 'agent-13', 'agent-16', 'agent-20'] as const;
    const agentId = req.params.agentId as (typeof validIds)[number];
    if (!validIds.includes(agentId)) {
      res.status(404).json({
        requestId: authReq.requestId,
        error: {
          code: 'UNKNOWN_SPECIALIST_AGENT',
          message: `Specialist executor not available for ${req.params.agentId}. Supported: ${validIds.join(', ')}.`,
        },
      });
      return;
    }
    const parsed = SpecialistExecutionRequestSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        requestId: authReq.requestId,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid specialist payload.' },
      });
      return;
    }
    try {
      const result = executeSpecialistAgent(db, {
        agentId,
        input: parsed.data,
        requestId: authReq.requestId,
        actorId: authReq.authUser?.id ?? 'workspace-viewer',
        actorRole: authReq.authUser?.role ?? 'VIEWER',
      });
      res.json(envelope(req, result));
    } catch (err) {
      res.status(422).json({
        requestId: authReq.requestId,
        error: { code: 'SPECIALIST_EXECUTION_ERROR', message: err instanceof Error ? err.message : 'Specialist failed.' },
      });
    }
  });

  const aiResearchSchema = z.object({
    instrumentId: z.string().min(1),
    userQuestion: z.string().max(1500).optional(),
  });

  router.post('/ai/research', async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const budget = checkAiDailyCostBudget(db);
    if (!budget.allowed) {
      res.status(429).json({
        requestId: authReq.requestId,
        error: {
          code: 'AI_COST_BUDGET_EXCEEDED',
          message: `Daily AI cost cap ($${budget.dailyCapUsd}) reached ($${budget.spentLast24hUsd} spent in last 24h).`,
        },
      });
      return;
    }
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
    const budget = checkAiDailyCostBudget(db);
    if (!budget.allowed) {
      res.status(429).json({
        requestId: authReq.requestId,
        error: { code: 'AI_COST_BUDGET_EXCEEDED', message: `Daily AI cost cap ($${budget.dailyCapUsd}) reached.` },
      });
      return;
    }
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
    const budget = checkAiDailyCostBudget(db);
    if (!budget.allowed) {
      res.status(429).json({
        requestId: authReq.requestId,
        error: { code: 'AI_COST_BUDGET_EXCEEDED', message: `Daily AI cost cap ($${budget.dailyCapUsd}) reached.` },
      });
      return;
    }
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
    const authReq = req as AuthenticatedRequest;
    const requestedId = typeof req.query.portfolioId === 'string' && req.query.portfolioId.trim().length > 0
      ? req.query.portfolioId.trim()
      : 'port-global-core';

    if (requestedId !== 'port-global-core') {
      const row = db.prepare('SELECT user_id FROM portfolios WHERE id = ?').get(requestedId) as { user_id: string } | undefined;
      if (!row) {
        res.status(404).json({ requestId: authReq.requestId, error: { code: 'NOT_FOUND', message: 'Portfolio not found.' } });
        return;
      }
      const isOwnerOrAdmin = authReq.authUser && (authReq.authUser.id === row.user_id || authReq.authUser.role === 'ADMIN');
      if (!isOwnerOrAdmin) {
        res.status(403).json({ requestId: authReq.requestId, error: { code: 'FORBIDDEN_OWNERSHIP', message: 'You do not have access to this portfolio.' } });
        return;
      }
    }

    const { portfolio, holdings } = getPortfolioHoldings(db, requestedId);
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

  const createPortfolioSchema = z.object({
    name: z.string().min(2).max(100),
    baseCurrency: z.enum(['USD', 'INR', 'EUR', 'GBP', 'JPY', 'AED']).default('USD'),
    cashUsd: z.number().min(0).max(1_000_000_000).default(100_000),
    benchmarkSymbol: z.string().min(1).max(24).default('SPY'),
  });

  router.post('/portfolios', requireRole(['ADMIN', 'ANALYST', 'VIEWER']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = createPortfolioSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid portfolio payload.' } });
      return;
    }
    const id = `port-${crypto.randomUUID().slice(0, 12)}`;
    const nowUtc = new Date().toISOString();
    db.prepare(`
      INSERT INTO portfolios (id, user_id, name, base_currency, cash_usd, benchmark_symbol, created_at_utc)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(id, authReq.authUser!.id, parsed.data.name.trim(), parsed.data.baseCurrency, parsed.data.cashUsd, parsed.data.benchmarkSymbol.toUpperCase(), nowUtc);

    writeAuditLog(db, {
      eventType: 'PORTFOLIO_CREATED',
      actorId: authReq.authUser!.id,
      actorRole: authReq.authUser!.role,
      entityType: 'PORTFOLIO',
      entityId: id,
      payload: { name: parsed.data.name.trim(), baseCurrency: parsed.data.baseCurrency },
      requestId: authReq.requestId,
    });
    res.status(201).json(envelope(req, { id, userId: authReq.authUser!.id, ...parsed.data, createdAtUtc: nowUtc }));
  });

  const updatePortfolioSchema = z.object({
    name: z.string().min(2).max(100).optional(),
    cashUsd: z.number().min(0).max(1_000_000_000).optional(),
    benchmarkSymbol: z.string().min(1).max(24).optional(),
  });

  router.patch('/portfolios/:id', requireRole(['ADMIN', 'ANALYST', 'VIEWER']), (req, res) => {
    const authReq = req as unknown as AuthenticatedRequest;
    const parsed = updatePortfolioSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid portfolio update.' } });
      return;
    }
    const existing = db
      .prepare('SELECT id, user_id, name, base_currency, cash_usd, benchmark_symbol FROM portfolios WHERE id = ?')
      .get(req.params.id) as
      | { id: string; user_id: string; name: string; base_currency: string; cash_usd: number; benchmark_symbol: string }
      | undefined;

    if (!existing) {
      res.status(404).json({ requestId: authReq.requestId, error: { code: 'NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }
    if (existing.user_id !== authReq.authUser!.id && authReq.authUser!.role !== 'ADMIN') {
      res.status(403).json({
        requestId: authReq.requestId,
        error: { code: 'FORBIDDEN_OWNERSHIP', message: 'Only the portfolio owner or an ADMIN can modify this portfolio.' },
      });
      return;
    }

    const nextName = parsed.data.name ? parsed.data.name.trim() : existing.name;
    const nextCash = parsed.data.cashUsd ?? existing.cash_usd;
    const nextBenchmark = parsed.data.benchmarkSymbol ? parsed.data.benchmarkSymbol.toUpperCase() : existing.benchmark_symbol;

    db.prepare('UPDATE portfolios SET name = ?, cash_usd = ?, benchmark_symbol = ? WHERE id = ?').run(
      nextName,
      nextCash,
      nextBenchmark,
      existing.id
    );
    writeAuditLog(db, {
      eventType: 'PORTFOLIO_UPDATED',
      actorId: authReq.authUser!.id,
      actorRole: authReq.authUser!.role,
      entityType: 'PORTFOLIO',
      entityId: existing.id,
      payload: { name: nextName, cashUsd: nextCash, benchmarkSymbol: nextBenchmark },
      requestId: authReq.requestId,
    });

    res.json(
      envelope(req, {
        id: existing.id,
        userId: existing.user_id,
        name: nextName,
        baseCurrency: existing.base_currency,
        cashUsd: nextCash,
        benchmarkSymbol: nextBenchmark,
      })
    );
  });

  // 8b. Watchlists CRUD (tenant-scoped to signed-in user or workspace-default)
  router.get('/watchlists', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const ownerId = authReq.authUser?.id ?? 'workspace-default';
    const items = db
      .prepare('SELECT * FROM watchlists WHERE user_id = ? ORDER BY created_at_utc DESC')
      .all(ownerId);
    res.json(envelope(req, { items, total: items.length }));
  });

  const watchlistAddSchema = z.object({
    instrumentSymbol: z.string().min(1).max(24),
    notes: z.string().max(300).optional(),
  });

  router.post('/watchlists', (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = watchlistAddSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid watchlist payload.' } });
      return;
    }
    const ownerId = authReq.authUser?.id ?? 'workspace-default';
    const symbol = parsed.data.instrumentSymbol.toUpperCase().trim();
    const id = `wl-${crypto.randomUUID().slice(0, 12)}`;
    const nowUtc = new Date().toISOString();
    db.prepare(`
      INSERT INTO watchlists (id, user_id, instrument_symbol, notes, created_at_utc)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(user_id, instrument_symbol)
      DO UPDATE SET notes = excluded.notes
    `).run(id, ownerId, symbol, parsed.data.notes ?? '', nowUtc);

    const saved = db
      .prepare('SELECT * FROM watchlists WHERE user_id = ? AND instrument_symbol = ?')
      .get(ownerId, symbol);
    res.status(201).json(envelope(req, saved));
  });

  router.delete('/watchlists/:symbol', (req, res) => {
    const authReq = req as unknown as AuthenticatedRequest;
    const ownerId = authReq.authUser?.id ?? 'workspace-default';
    const symbol = req.params.symbol.toUpperCase().trim();
    const info = db
      .prepare('DELETE FROM watchlists WHERE user_id = ? AND instrument_symbol = ?')
      .run(ownerId, symbol);
    res.json(envelope(req, { deleted: info.changes > 0, symbol }));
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

  // =========================================================================
  // 11. Milestone 13 — Controlled Global Web Beta, Account Lifecycle & Admin Ops
  // =========================================================================
  const providerRegistry = createDefaultProviderRegistry(db);

  router.get('/status/services', (req, res) => {
    res.json(
      envelope(req, {
        ...getPublicServiceStatus(db),
        betaConfig: {
          registrationMode: getBetaConfig(db).registrationMode,
          activeTermsVersion: getBetaConfig(db).activeTermsVersion,
          activePrivacyVersion: getBetaConfig(db).activePrivacyVersion,
        },
        featureFlags: listFeatureFlags(db),
      })
    );
  });

  router.get('/account/profile', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const profile = getUserAccountProfile(db, authReq.authUser!.id);
    if (!profile) {
      res.status(404).json({ requestId: authReq.requestId, error: { code: 'NOT_FOUND', message: 'User profile not found.' } });
      return;
    }
    res.json(envelope(req, { profile, betaConfig: getBetaConfig(db) }));
  });

  const updateProfileSchema = z.object({
    displayName: z.string().min(2).max(80).optional(),
    acceptConsent: z.boolean().optional(),
  });

  router.patch('/account/profile', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid profile update.' } });
      return;
    }
    const profile = updateUserProfileAndConsent(db, {
      user: authReq.authUser!,
      displayName: parsed.data.displayName,
      acceptConsent: parsed.data.acceptConsent,
      requestId: authReq.requestId,
    });
    res.json(envelope(req, { profile }));
  });

  router.get('/account/export', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const exported = exportUserAccountData(db, authReq.authUser!, authReq.requestId);
    res.json(envelope(req, exported));
  });

  const accountActionSchema = z.object({
    reason: z.string().max(300).optional(),
  });

  router.post('/account/deactivate', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = accountActionSchema.safeParse(req.body ?? {});
    const result = deactivateOrRequestDeletionForUser(db, {
      user: authReq.authUser!,
      mode: 'DEACTIVATE',
      reason: parsed.success ? parsed.data.reason : undefined,
      requestId: authReq.requestId,
    });
    res.json(envelope(req, result));
  });

  router.post('/account/delete-request', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = accountActionSchema.safeParse(req.body ?? {});
    const result = deactivateOrRequestDeletionForUser(db, {
      user: authReq.authUser!,
      mode: 'DELETE_REQUEST',
      reason: parsed.success ? parsed.data.reason : undefined,
      requestId: authReq.requestId,
    });
    res.json(envelope(req, result));
  });

  const feedbackSchema = z.object({
    category: z.enum([
      'BUG',
      'FEATURE',
      'DATA_QUALITY',
      'UX',
      'RESEARCH_REPORT',
      'AI_RESPONSE',
      'PERFORMANCE',
      'SUPPORT',
    ]),
    severity: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']).default('MEDIUM'),
    title: z.string().min(4).max(140),
    description: z.string().min(10).max(2000),
  });

  router.post('/feedback', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid feedback submission.' } });
      return;
    }
    const created = submitUserFeedback(db, {
      userId: authReq.authUser!.id,
      userRole: authReq.authUser!.role,
      category: parsed.data.category,
      severity: parsed.data.severity,
      title: parsed.data.title,
      description: parsed.data.description,
      requestId: authReq.requestId,
    });
    recordBetaAnalyticsEvent(db, {
      userId: authReq.authUser!.id,
      eventType: 'FEEDBACK_SUBMITTED',
      featureKey: `feedback_${parsed.data.category.toLowerCase()}`,
    });
    res.status(201).json(envelope(req, created));
  });

  // User-scoped feedback retrieval (prevents cross-user access)
  router.get('/feedback/mine', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const rows = db
      .prepare('SELECT id, category, severity, title, description, status, created_at_utc FROM user_feedback WHERE user_id = ? ORDER BY created_at_utc DESC LIMIT 50')
      .all(authReq.authUser!.id);
    res.json(envelope(req, { items: rows }));
  });

  // Admin-only Beta Operations Panel APIs
  router.get('/admin/beta/overview', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const overview = getAdminBetaOverview(db);
    res.json(
      envelope(req, {
        ...overview,
        providerAdapters: providerRegistry.getAdapterMetrics(),
      })
    );
  });

  const betaConfigPatchSchema = z.object({
    registrationMode: z.enum(['OPEN', 'INVITE_ONLY', 'CLOSED']).optional(),
    maxBetaUsers: z.number().int().min(1).max(100_000).optional(),
    activeTermsVersion: z.string().min(2).max(40).optional(),
    activePrivacyVersion: z.string().min(2).max(40).optional(),
  });

  router.patch('/admin/beta/config', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = betaConfigPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid beta config.' } });
      return;
    }
    const updated = updateBetaConfig(db, {
      ...parsed.data,
      actor: authReq.authUser!,
      requestId: authReq.requestId,
    });
    res.json(envelope(req, updated));
  });

  const inviteCreateSchema = z.object({
    email: z.string().email().max(160).nullable().optional(),
    assignedRole: z.enum(['VIEWER', 'ANALYST']).default('VIEWER'),
    expiresInDays: z.number().int().min(1).max(90).default(14),
  });

  router.post('/admin/beta/invitations', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = inviteCreateSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid invitation.' } });
      return;
    }
    const invite = createBetaInvitation(db, {
      email: parsed.data.email ?? null,
      assignedRole: parsed.data.assignedRole,
      expiresInDays: parsed.data.expiresInDays,
      actor: authReq.authUser!,
      requestId: authReq.requestId,
    });
    res.status(201).json(envelope(req, invite));
  });

  router.delete('/admin/beta/invitations/:code', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const revoked = revokeBetaInvitation(db, req.params.code, authReq.authUser!, authReq.requestId);
    if (!revoked) {
      res.status(404).json({ requestId: authReq.requestId, error: { code: 'NOT_FOUND', message: 'Active invitation not found.' } });
      return;
    }
    res.json(envelope(req, { code: req.params.code.toUpperCase(), status: 'REVOKED' }));
  });

  const userStatusPatchSchema = z.object({
    status: z.enum(['ACTIVE', 'SUSPENDED', 'DEACTIVATED']),
    reason: z.string().max(300).optional(),
  });

  router.patch('/admin/beta/users/:userId/status', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = userStatusPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Invalid status payload.' } });
      return;
    }
    try {
      const updated = updateUserAccountStatusByAdmin(db, {
        targetUserId: req.params.userId,
        status: parsed.data.status,
        reason: parsed.data.reason,
        actor: authReq.authUser!,
        requestId: authReq.requestId,
      });
      res.json(envelope(req, updated));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Status update failed';
      res.status(msg === 'USER_NOT_FOUND' ? 404 : 400).json({ requestId: authReq.requestId, error: { code: msg, message: msg } });
    }
  });

  const featureFlagPutSchema = z.object({
    enabled: z.boolean(),
    rolloutStage: z.enum(['INTERNAL', 'BETA', 'GA', 'DISABLED']).optional(),
  });

  router.put('/admin/beta/feature-flags/:flagKey', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = featureFlagPutSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Invalid feature flag payload.' } });
      return;
    }
    try {
      const updated = updateFeatureFlag(db, {
        flagKey: req.params.flagKey,
        enabled: parsed.data.enabled,
        rolloutStage: parsed.data.rolloutStage,
        actor: authReq.authUser!,
        requestId: authReq.requestId,
      });
      res.json(envelope(req, updated));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Feature flag update failed';
      const status = msg.startsWith('BLOCKED_BY_SAFETY_POLICY') ? 403 : msg === 'FEATURE_FLAG_NOT_FOUND' ? 404 : 400;
      res.status(status).json({ requestId: authReq.requestId, error: { code: status === 403 ? 'BLOCKED_BY_SAFETY_POLICY' : 'FLAG_UPDATE_ERROR', message: msg } });
    }
  });

  const feedbackStatusSchema = z.object({
    status: z.enum(['OPEN', 'TRIAGED', 'RESOLVED']),
  });

  router.patch('/admin/beta/feedback/:id', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = feedbackStatusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Invalid feedback status.' } });
      return;
    }
    const ok = updateFeedbackStatusByAdmin(db, {
      id: req.params.id,
      status: parsed.data.status,
      actor: authReq.authUser!,
      requestId: authReq.requestId,
    });
    if (!ok) {
      res.status(404).json({ requestId: authReq.requestId, error: { code: 'NOT_FOUND', message: 'Feedback record not found.' } });
      return;
    }
    res.json(envelope(req, { id: req.params.id, status: parsed.data.status }));
  });

  // =========================================================================
  // 12. Milestone 13 — Market-Data Provider Adapters, Canonical Metadata & Quality Audit
  // =========================================================================
  router.get('/markets/providers/adapters', (req, res) => {
    res.json(
      envelope(req, {
        adapters: providerRegistry.getAdapterMetrics(),
        globalCoverageMatrix: getProgressiveGlobalCoverageMatrix(db),
      })
    );
  });

  router.get('/instruments/:id/canonical', (req, res) => {
    const inst = getInstrumentById(db, req.params.id);
    if (!inst) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Instrument not found.' } });
      return;
    }
    const ex = listExchanges(db).find((e) => e.code === inst.exchangeCode) ?? null;
    res.json(envelope(req, enrichInstrumentCanonicalMetadata(inst, ex)));
  });

  const qualityAuditSchema = z.object({
    instrumentId: z.string().min(1),
    maxStaleSeconds: z.number().int().min(1).max(31_536_000).default(86400 * 30),
    secondaryReferencePrice: z.number().positive().nullable().optional(),
    reportedCurrency: z.string().length(3).optional(),
  });

  router.post('/markets/quality-audit', (req, res) => {
    const parsed = qualityAuditSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid quality audit payload.' } });
      return;
    }
    const inst = getInstrumentById(db, parsed.data.instrumentId);
    if (!inst) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Instrument not found.' } });
      return;
    }
    const bars = getOhlcvPointInTime(db, inst.id, { limit: 120 });
    const corpDates = getCorporateActions(db, inst.id).map((c) => c.exDate);
    const report = auditMarketDataQuality({
      instrumentId: inst.id,
      bars,
      asOfUtc: inst.asOfUtc,
      maxStaleSeconds: parsed.data.maxStaleSeconds,
      secondaryReferencePrice: parsed.data.secondaryReferencePrice,
      knownCorporateActionDates: corpDates,
      expectedCurrency: inst.currency,
      reportedCurrency: parsed.data.reportedCurrency ?? inst.currency,
    });
    const actionGate = assertCriticalDataQualityForAction(report);
    res.json(envelope(req, { report, actionGate }));
  });

  // =========================================================================
  // 13. Milestone 13 — Institutional Research Intelligence & Versioned Reports
  // =========================================================================
  router.get('/research/company/:id', (req, res) => {
    const dossier = buildCompanyIntelligenceDossier(db, req.params.id);
    if (!dossier) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Instrument not found for company intelligence dossier.' } });
      return;
    }
    res.json(envelope(req, dossier, dossier.dataMode));
  });

  router.get('/research/radar', (req, res) => {
    const validClassifications: ResearchClassification[] = [
      'BUY SETUP FOR RESEARCH',
      'WATCH',
      'WAIT',
      'AVOID',
      'INSUFFICIENT EVIDENCE',
    ];
    const rawClass = typeof req.query.classification === 'string' ? req.query.classification : undefined;
    const classification = validClassifications.includes(rawClass as ResearchClassification)
      ? (rawClass as ResearchClassification)
      : undefined;
    const minLiquidityScore =
      typeof req.query.minLiquidityScore === 'string' && Number.isFinite(Number(req.query.minLiquidityScore))
        ? Number(req.query.minLiquidityScore)
        : undefined;

    const radar = runOpportunityAndRiskRadar(db, {
      assetClass: typeof req.query.assetClass === 'string' ? req.query.assetClass : undefined,
      exchange: typeof req.query.exchange === 'string' ? req.query.exchange : undefined,
      classification,
      minLiquidityScore,
    });
    res.json(envelope(req, radar));
  });

  router.get('/research/reports', (req, res) => {
    const instrumentId = typeof req.query.instrumentId === 'string' ? req.query.instrumentId : undefined;
    const reports = listResearchReports(db, instrumentId);
    res.json(envelope(req, { reports, total: reports.length }));
  });

  router.get('/research/reports/compare', (req, res) => {
    const baseId = typeof req.query.baseId === 'string' ? req.query.baseId : '';
    const compareId = typeof req.query.compareId === 'string' ? req.query.compareId : '';
    if (!baseId || !compareId) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'baseId and compareId query parameters are required.' } });
      return;
    }
    const diff = compareResearchReports(db, baseId, compareId);
    if (!diff) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'One or both research report versions were not found.' } });
      return;
    }
    res.json(envelope(req, diff));
  });

  router.get('/research/reports/:id/export', (req, res) => {
    const report = getResearchReportById(db, req.params.id);
    if (!report) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Research report not found.' } });
      return;
    }
    const format = req.query.format === 'markdown' ? 'markdown' : 'json';
    if (format === 'markdown') {
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.send(exportResearchReportMarkdown(report));
      return;
    }
    res.json(envelope(req, report));
  });

  const createReportSchema = z.object({
    instrumentId: z.string().min(1),
    customThesisFocus: z.string().max(400).optional(),
  });

  router.post('/research/reports', async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = createReportSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Valid instrumentId is required.' } });
      return;
    }
    try {
      const saved = await generateAndSaveResearchReport(db, {
        instrumentId: parsed.data.instrumentId,
        customThesisFocus: parsed.data.customThesisFocus,
        actorId: authReq.authUser?.id ?? 'workspace-researcher',
        actorEmail: authReq.authUser?.email ?? 'workspace-researcher@titan.local',
        actorRole: authReq.authUser?.role ?? 'VIEWER',
        requestId: authReq.requestId,
      });
      res.status(201).json(envelope(req, saved));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Report generation failed';
      res.status(msg === 'INSTRUMENT_NOT_FOUND' ? 404 : 500).json({
        requestId: authReq.requestId,
        error: { code: msg === 'INSTRUMENT_NOT_FOUND' ? 'NOT_FOUND' : 'REPORT_GENERATION_FAILED', message: msg },
      });
    }
  });

  // =========================================================================
  // 14. Milestone 13 — Configurable Portfolio Digital Twin & Rebalance Comparator
  // =========================================================================
  router.get('/portfolios/digital-twin/presets', (req, res) => {
    res.json(envelope(req, { presets: DIGITAL_TWIN_PRESETS }));
  });

  const digitalTwinSimulateSchema = z.object({
    portfolioId: z.string().default('port-global-core'),
    scenarioName: z.string().min(2).max(120).default('Custom Multi-Factor Stress Scenario'),
    equityShockPct: z.number().min(-80).max(50).default(-20),
    interestRateShockBps: z.number().min(-500).max(800).default(100),
    inflationShockPct: z.number().min(-5).max(15).default(2.0),
    fxShockPctByCurrency: z.record(z.string(), z.number().min(-50).max(50)).optional(),
    commodityShockPct: z.number().min(-60).max(80).default(0),
    sectorShocksPct: z.record(z.string(), z.number().min(-70).max(50)).optional(),
    correlationBreakdownMultiplier: z.number().min(1.0).max(2.5).default(1.25),
    liquidityHaircutPct: z.number().min(0).max(30).default(1.0),
  });

  router.post('/portfolios/digital-twin/simulate', (req, res) => {
    const parsed = digitalTwinSimulateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid Digital Twin scenario parameters.' } });
      return;
    }
    const port = db.prepare('SELECT id, cash_usd FROM portfolios WHERE id = ?').get(parsed.data.portfolioId) as
      | { id: string; cash_usd: number }
      | undefined;
    if (!port) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }
    const { holdings: holdingInputs } = getPortfolioHoldings(db, port.id);
    const result = runConfigurableDigitalTwinScenario(holdingInputs, Number(port.cash_usd), parsed.data);
    res.json(envelope(req, result, 'SIMULATED_RESEARCH'));
  });

  const digitalTwinCompareSchema = z.object({
    portfolioId: z.string().default('port-global-core'),
    proposedWeightsBySymbol: z.record(z.string(), z.number().min(0).max(100)),
    transactionCostBps: z.number().min(0).max(250).default(15),
    taxJurisdiction: z.enum(['US_FEDERAL_2026', 'INDIA_FY2025_26']).default('US_FEDERAL_2026'),
  });

  router.post('/portfolios/digital-twin/compare', (req, res) => {
    const parsed = digitalTwinCompareSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid rebalance comparison payload.' } });
      return;
    }
    const port = db.prepare('SELECT id, cash_usd FROM portfolios WHERE id = ?').get(parsed.data.portfolioId) as
      | { id: string; cash_usd: number }
      | undefined;
    if (!port) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Portfolio not found.' } });
      return;
    }
    const { holdings: holdingInputs } = getPortfolioHoldings(db, port.id);
    try {
      const comparison = comparePortfolioAllocations(holdingInputs, Number(port.cash_usd), {
        proposedWeightsBySymbol: parsed.data.proposedWeightsBySymbol,
        transactionCostBps: parsed.data.transactionCostBps,
        taxJurisdiction: parsed.data.taxJurisdiction,
      });
      res.json(envelope(req, comparison, 'SIMULATED_RESEARCH'));
    } catch (err) {
      res.status(400).json({ error: { code: 'INVALID_ALLOCATION', message: err instanceof Error ? err.message : 'Invalid target weights.' } });
    }
  });

  // =========================================================================
  // 15. Milestone 13 — Production Operations & Actionable Alerting
  // =========================================================================
  router.get('/ops/status', (req, res) => {
    res.json(envelope(req, getPublicServiceStatus(db)));
  });

  router.get('/ops/alerts', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const evaluation = evaluateOperationalAlerts(db, { registry: providerRegistry });
    res.json(envelope(req, evaluation));
  });

  // =========================================================================
  // 16. Milestone 14 — Deployment Probes, Beta Onboarding & Privacy Analytics
  // =========================================================================
  router.get('/health/live', (req, res) => {
    res.json(envelope(req, getLivenessProbe()));
  });

  router.get('/health/ready', (req, res) => {
    const probe = getReadinessProbe(db);
    res.status(probe.status === 'NOT_READY' ? 503 : 200).json(envelope(req, probe));
  });

  router.get('/health/build', (req, res) => {
    res.json(envelope(req, getBuildMetadata()));
  });

  router.get('/ops/deployment-profile', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    res.json(envelope(req, getEnvironmentProfile()));
  });

  router.get('/beta/onboarding', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    recordBetaAnalyticsEvent(db, {
      userId: authReq.authUser!.id,
      eventType: 'SESSION_ACTIVE',
      featureKey: 'beta_onboarding',
    });
    res.json(envelope(req, getUserOnboarding(db, authReq.authUser!.id)));
  });

  const onboardingPatchSchema = z.object({
    preferredMarkets: z.array(z.string().min(2).max(16)).min(1).max(10).optional(),
    preferredCurrencies: z.array(z.string().min(3).max(6)).min(1).max(7).optional(),
    walkthroughCompleted: z.boolean().optional(),
    initialWatchlistSymbols: z.array(z.string().min(1).max(24)).max(10).optional(),
  });

  router.patch('/beta/onboarding', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = onboardingPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message ?? 'Invalid onboarding update.' } });
      return;
    }
    try {
      const updated = updateUserOnboarding(db, {
        user: authReq.authUser!,
        preferredMarkets: parsed.data.preferredMarkets,
        preferredCurrencies: parsed.data.preferredCurrencies,
        walkthroughCompleted: parsed.data.walkthroughCompleted,
        initialWatchlistSymbols: parsed.data.initialWatchlistSymbols,
        requestId: authReq.requestId,
      });
      res.json(envelope(req, updated));
    } catch (err) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'ONBOARDING_ERROR', message: err instanceof Error ? err.message : 'Onboarding update failed.' } });
    }
  });

  router.get('/admin/beta/analytics', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    res.json(envelope(req, getBetaAnalyticsSummary(db)));
  });

  // =========================================================================
  // 17. Milestone 14 — Market-Data Activation Gates & Provenance Display
  // =========================================================================
  router.get('/markets/provenance/:instrumentId', (req, res) => {
    const view = buildMarketDataProvenanceView(db, req.params.instrumentId);
    if (!view) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Instrument not found.' } });
      return;
    }
    res.json(envelope(req, view));
  });

  router.get('/admin/providers/entitlements', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    res.json(envelope(req, { providers: listProviderEntitlements(db) }));
  });

  const providerEntitlementPatchSchema = z.object({
    accountVerified: z.boolean().optional(),
    contractStatus: z.enum(['UNCONTRACTED', 'NEGOTIATION', 'ACTIVE_VERIFIED', 'SUSPENDED']).optional(),
    permittedExchanges: z.array(z.string().min(2).max(16)).optional(),
    permittedAssetClasses: z.array(z.string().min(2).max(32)).optional(),
    permittedUseCases: z.array(z.string().min(2).max(64)).optional(),
    displayRightsVerified: z.boolean().optional(),
    redistributionRightsVerified: z.boolean().optional(),
    dataRetentionRights: z.enum(['NONE', 'CACHE_24H', 'HISTORICAL_PERMITTED']).optional(),
    rateLimitPerMinute: z.number().int().min(1).max(6000).optional(),
    monthlyCostCapUsd: z.number().min(0).max(500_000).optional(),
  });

  router.patch('/admin/providers/entitlements/:providerId', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = providerEntitlementPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Invalid provider entitlement payload.' } });
      return;
    }
    try {
      const updated = configureProviderEntitlement(db, {
        providerId: req.params.providerId,
        ...parsed.data,
        actor: authReq.authUser!,
        requestId: authReq.requestId,
      });
      res.json(envelope(req, updated));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Entitlement update failed';
      res.status(msg.startsWith('PROVIDER_NOT_FOUND') ? 404 : 400).json({ requestId: authReq.requestId, error: { code: 'ENTITLEMENT_ERROR', message: msg } });
    }
  });

  router.post('/admin/providers/validate/:providerId', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    try {
      const report = await validateProviderData(db, {
        providerId: req.params.providerId,
        sampleInstrumentId: typeof req.body?.sampleInstrumentId === 'string' ? req.body.sampleInstrumentId : undefined,
        actor: authReq.authUser!,
        requestId: authReq.requestId,
      });
      res.json(envelope(req, report));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Validation failed';
      res.status(msg.startsWith('PROVIDER_NOT_FOUND') ? 404 : 400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_FAILED', message: msg } });
    }
  });

  router.post('/admin/providers/activate/:providerId', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    try {
      const result = activateProvider(db, {
        providerId: req.params.providerId,
        actor: authReq.authUser!,
        requestId: authReq.requestId,
      });
      if (!result.activated) {
        res.status(412).json({
          ...envelope(req, result),
          error: {
            code: 'PROVIDER_NOT_AUTHORIZED',
            message: 'HTTP 412 — PROVIDER_NOT_AUTHORIZED: Unlicensed or unvalidated market-data provider cannot be activated.',
          },
        });
        return;
      }
      res.status(200).json(envelope(req, result));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Activation error';
      res.status(msg.startsWith('PROVIDER_NOT_FOUND') ? 404 : 400).json({ requestId: authReq.requestId, error: { code: 'ACTIVATION_BLOCKED', message: msg } });
    }
  });

  // =========================================================================
  // 18. Milestone 14 — AI Quality Program, Peer Comparison & Model Governance
  // =========================================================================
  router.get('/research/peers/:instrumentId', (req, res) => {
    const matrix = buildPeerComparisonMatrix(db, req.params.instrumentId);
    if (!matrix) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Instrument not found.' } });
      return;
    }
    res.json(envelope(req, matrix));
  });

  router.post('/admin/ai/evaluate', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const report = runAiIntelligenceEvaluationSuite(db, {
      actor: authReq.authUser!,
      requestId: authReq.requestId,
      modelVersion: typeof req.body?.modelVersion === 'string' ? req.body.modelVersion : undefined,
    });
    res.status(201).json(envelope(req, report));
  });

  router.get('/admin/ai/evaluations', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    res.json(envelope(req, { runs: listAiEvalRuns(db, 20) }));
  });

  const researchFeedbackSchema = z.object({
    reportId: z.string().max(100).optional().nullable(),
    agentRunId: z.string().max(100).optional().nullable(),
    usefulnessRating: z.number().int().min(1).max(5),
    citationQualityRating: z.number().int().min(1).max(5),
    clarityRating: z.number().int().min(1).max(5),
    missingInfoNote: z.string().max(1000).optional(),
    incorrectStatementNote: z.string().max(1000).optional(),
  });

  router.post('/research/feedback', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = researchFeedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Ratings must be integers 1–5.' } });
      return;
    }
    const created = submitResearchFeedback(db, {
      user: authReq.authUser!,
      ...parsed.data,
      requestId: authReq.requestId,
    });
    recordBetaAnalyticsEvent(db, {
      userId: authReq.authUser!.id,
      eventType: 'FEEDBACK_SUBMITTED',
      featureKey: 'research_quality_feedback',
    });
    res.status(201).json(envelope(req, created));
  });

  router.get('/research/feedback', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const allUsers = req.query.scope === 'all' && authReq.authUser!.role === 'ADMIN';
    res.json(envelope(req, { items: listResearchFeedback(db, { user: authReq.authUser!, allUsers }) }));
  });

  router.get('/admin/ai/model-governance', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    res.json(envelope(req, getModelGovernanceState(db)));
  });

  const modelActionSchema = z.object({
    action: z.enum(['PROMOTE_STAGED', 'ROLLBACK']),
  });

  router.post('/admin/ai/model-governance/:modelId', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = modelActionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Action must be PROMOTE_STAGED or ROLLBACK.' } });
      return;
    }
    try {
      const model = promoteOrRollbackModel(db, {
        modelId: req.params.modelId,
        action: parsed.data.action,
        actor: authReq.authUser!,
        requestId: authReq.requestId,
      });
      res.json(envelope(req, model));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Governance update failed';
      res.status(msg.startsWith('MODEL_NOT_FOUND') ? 404 : 412).json({ requestId: authReq.requestId, error: { code: 'GOVERNANCE_GATE', message: msg } });
    }
  });

  // =========================================================================
  // 19. Milestone 14 — Commercial Readiness (Billing Disabled) & Security Posture
  // =========================================================================
  router.get('/commercial/plans', (req, res) => {
    res.json(envelope(req, getCommercialPlanCatalog()));
  });

  router.get('/commercial/subscription', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    res.json(envelope(req, getUserSubscription(db, authReq.authUser!.id)));
  });

  router.get('/commercial/usage', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    res.json(envelope(req, getUserUsageSummary(db, authReq.authUser!.id)));
  });

  const entitlementCheckSchema = z.object({
    feature: z.enum(['API_ACCESS', 'ADVANCED_ANALYTICS', 'EXPORT', 'AI_REQUESTS', 'REPORT_GENERATION', 'RESEARCH_DOSSIERS']),
    recordMeterUnit: z.boolean().optional(),
  });

  router.post('/commercial/entitlements/check', requireRole(['VIEWER', 'ANALYST', 'ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = entitlementCheckSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Invalid entitlement feature key.' } });
      return;
    }
    const result = checkFeatureEntitlement(db, {
      userId: authReq.authUser!.id,
      feature: parsed.data.feature,
    });
    if (
      result.allowed &&
      parsed.data.recordMeterUnit &&
      (parsed.data.feature === 'AI_REQUESTS' || parsed.data.feature === 'REPORT_GENERATION' || parsed.data.feature === 'RESEARCH_DOSSIERS')
    ) {
      recordUsageMeterEvent(db, {
        userId: authReq.authUser!.id,
        metricKey: parsed.data.feature,
        units: 1,
      });
    }
    res.json(envelope(req, result));
  });

  const adminSubscriptionPatchSchema = z.object({
    tierId: z.enum(['FREE_RESEARCH', 'ADVANCED_RESEARCH', 'PROFESSIONAL_INTELLIGENCE', 'INSTITUTIONAL']).optional(),
    status: z.enum(['BETA_COMPLIMENTARY', 'ACTIVE', 'TRIALING', 'GRACE_PERIOD', 'CANCELLED', 'SUSPENDED']).optional(),
    gracePeriodDays: z.number().int().min(1).max(90).nullable().optional(),
    cancelAtPeriodEnd: z.boolean().optional(),
  });

  router.patch('/admin/commercial/subscriptions/:userId', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = adminSubscriptionPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Invalid subscription update payload.' } });
      return;
    }
    const updated = updateUserSubscription(db, {
      targetUserId: req.params.userId,
      ...parsed.data,
      actor: authReq.authUser!,
      requestId: authReq.requestId,
    });
    res.json(envelope(req, updated));
  });

  router.get('/admin/commercial/unit-economics', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    res.json(envelope(req, getUnitEconomicsSnapshot(db)));
  });

  router.get('/admin/security/posture', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    res.json(envelope(req, getSecurityPostureReport()));
  });

  // =========================================================================
  // 20. Milestone 15 — Security Assessment, Controlled Pilot, DR Drills & Legal Matrix
  // =========================================================================
  router.get('/admin/security/assessment/preflight', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    res.json(envelope(req, runPentestReadinessPreflight(db)));
  });

  router.get('/admin/security/assessment/findings', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    res.json(envelope(req, { findings: listSecurityFindings(db) }));
  });

  const securityFindingCreateSchema = z.object({
    domain: z.string().min(2).max(64),
    title: z.string().min(4).max(200),
    severity: z.enum(['CRITICAL', 'HIGH', 'MEDIUM', 'LOW', 'INFO']),
    businessImpact: z.string().min(4).max(500),
    sourceType: z.enum(['INTERNAL_PREFLIGHT', 'THIRD_PARTY_PENTEST', 'AUTOMATED_AUDIT']).optional(),
    remediationOwner: z.string().min(2).max(120),
    remediationPlan: z.string().min(4).max(600),
    evidenceRef: z.string().max(300).optional(),
  });

  router.post('/admin/security/assessment/findings', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = securityFindingCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Invalid security finding payload.' } });
      return;
    }
    const created = createSecurityFinding(db, {
      ...parsed.data,
      actor: authReq.authUser!,
      requestId: authReq.requestId,
    });
    res.status(201).json(envelope(req, created));
  });

  const securityFindingPatchSchema = z.object({
    retestStatus: z.enum(['OPEN', 'IN_REMEDIATION', 'READY_FOR_RETEST', 'VERIFIED_CLOSED', 'ACCEPTED_DEV_ONLY']),
    evidenceRef: z.string().max(300).optional(),
  });

  router.patch('/admin/security/assessment/findings/:id', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = securityFindingPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Invalid retest status.' } });
      return;
    }
    const updated = updateSecurityFindingStatus(db, {
      findingId: req.params.id,
      retestStatus: parsed.data.retestStatus,
      evidenceRef: parsed.data.evidenceRef,
      actor: authReq.authUser!,
      requestId: authReq.requestId,
    });
    if (!updated) {
      res.status(404).json({ requestId: authReq.requestId, error: { code: 'NOT_FOUND', message: 'Security finding not found.' } });
      return;
    }
    res.json(envelope(req, updated));
  });

  router.get('/admin/pilot/monitoring', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    res.json(envelope(req, getPilotMonitoringDashboard(db)));
  });

  router.get('/pilot/cohort', (req, res) => {
    res.json(envelope(req, getPilotCohortState(db)));
  });

  const pilotStopSchema = z.object({
    reason: z.string().min(4).max(500),
    suspendedCapabilities: z.array(z.string().min(2).max(64)).min(1).max(12),
  });

  router.post('/admin/pilot/incident-stop', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const parsed = pilotStopSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ requestId: authReq.requestId, error: { code: 'VALIDATION_ERROR', message: 'Reason and at least one capability are required.' } });
      return;
    }
    const cohort = triggerPilotIncidentStop(db, {
      reason: parsed.data.reason,
      suspendedCapabilities: parsed.data.suspendedCapabilities,
      actor: authReq.authUser!,
      requestId: authReq.requestId,
    });
    res.json(envelope(req, cohort));
  });

  router.post('/admin/pilot/incident-clear', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    const authReq = req as AuthenticatedRequest;
    const nextStatus = req.body?.nextStatus === 'ACTIVE' ? 'ACTIVE' : 'PREPARED';
    const cohort = clearPilotIncidentStop(db, {
      nextStatus,
      actor: authReq.authUser!,
      requestId: authReq.requestId,
    });
    res.json(envelope(req, cohort));
  });

  router.get('/admin/ops/resilience', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    res.json(envelope(req, getOperationalResilienceCatalog(db)));
  });

  router.post('/admin/ops/dr-drill', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), async (req, res) => {
    const authReq = req as AuthenticatedRequest;
    try {
      const drill = await executeLiveBackupRestoreDrill(db, {
        actor: authReq.authUser!,
        requestId: authReq.requestId,
      });
      res.status(201).json(envelope(req, drill));
    } catch (err) {
      res.status(500).json({
        requestId: authReq.requestId,
        error: { code: 'DR_DRILL_ERROR', message: err instanceof Error ? err.message : 'Restore drill failed.' },
      });
    }
  });

  router.get('/admin/ops/dr-drills', blockAiActorOnProtectedDomain, requireRole(['ADMIN']), (req, res) => {
    res.json(envelope(req, { drills: listDrDrillRuns(db, 20) }));
  });

  router.get('/markets/licensing-matrix', (req, res) => {
    res.json(envelope(req, getMarketDataLicensingMatrix(db)));
  });

  router.get('/compliance/legal-matrix', (req, res) => {
    res.json(envelope(req, getLegalComplianceMatrix(db)));
  });

  return router;
}
