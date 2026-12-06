import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { writeAuditLog, type AuthUser } from './auth.ts';
import { getBetaConfig, listFeatureFlags } from './betaService.ts';

export type BetaAnalyticsEventType =
  | 'SESSION_ACTIVE'
  | 'ONBOARDING_COMPLETED'
  | 'FEATURE_USED'
  | 'RESEARCH_REPORT_CREATED'
  | 'RESEARCH_REPORT_REVISITED'
  | 'WATCHLIST_UPDATED'
  | 'PAPER_TRADE_EXECUTED'
  | 'FEEDBACK_SUBMITTED'
  | 'APP_ERROR'
  | 'SESSION_FAILURE';

export interface UserOnboardingState {
  userId: string;
  preferredMarkets: string[];
  preferredCurrencies: string[];
  walkthroughCompleted: boolean;
  watchlistInitialized: boolean;
  emailVerified: boolean;
  onboardingCompletedAtUtc: string | null;
  updatedAtUtc: string;
  progressPct: number;
  featureAvailability: Array<{
    featureKey: string;
    label: string;
    availability: 'AVAILABLE_BETA' | 'SIMULATED_ONLY' | 'LOCKED_REQUIRES_LICENSE';
    note: string;
  }>;
  supportContact: {
    channel: string;
    responseSla: string;
    inAppFormSupported: boolean;
  };
}

const ANALYTICS_SALT = process.env.TITAN_ANALYTICS_SALT || 'titan-privacy-preserving-beta-salt-v1';

export function hashUserIdForAnalytics(userId: string): string {
  return crypto.createHash('sha256').update(`${ANALYTICS_SALT}:${userId}`).digest('hex').slice(0, 24);
}

const VALID_MARKETS = new Set(['NSE', 'BSE', 'NYSE', 'NASDAQ', 'LSE', 'TSE', 'SGX', 'DFM', 'GLOBAL_OTC']);
const VALID_CURRENCIES = new Set(['INR', 'USD', 'GBP', 'EUR', 'JPY', 'SGD', 'AED']);

export function getFeatureAvailabilityCatalog(db: Database.Database): UserOnboardingState['featureAvailability'] {
  const flags = listFeatureFlags(db);
  const byKey = new Map(flags.map((f) => [f.flagKey, f]));
  return [
    {
      featureKey: 'company_research_reports',
      label: 'Company Intelligence Dossiers & Versioned Reports',
      availability: byKey.get('institutional_research_reports')?.enabled === false ? 'LOCKED_REQUIRES_LICENSE' : 'AVAILABLE_BETA',
      note: 'Deterministic provenance & multi-agent analysis over SIMULATED_RESEARCH dataset; missing filings shown as UNAVAILABLE.',
    },
    {
      featureKey: 'portfolio_digital_twin',
      label: 'Portfolio Digital Twin Stress & Rebalance Lab',
      availability: 'SIMULATED_ONLY',
      note: 'Hypothetical multi-asset stress testing and informational rebalance comparison. Zero automated broker orders.',
    },
    {
      featureKey: 'paper_trading_and_risk_guardian',
      label: 'Paper Trading & Independent Risk Guardian',
      availability: 'SIMULATED_ONLY',
      note: 'Exact-order SHA-256 human approval and hard Risk Guardian guardrails in paper-trading mode only.',
    },
    {
      featureKey: 'licensed_realtime_market_feeds',
      label: 'Commercial Live Exchange Feeds',
      availability: 'LOCKED_REQUIRES_LICENSE',
      note: 'Requires verified commercial exchange contract, display/redistribution rights, and admin activation validation.',
    },
    {
      featureKey: 'live_broker_execution',
      label: 'Real-Money Broker Execution',
      availability: 'LOCKED_REQUIRES_LICENSE',
      note: 'Deterministically disabled in beta. Humans retain full manual execution authority outside PROJECT TITAN.',
    },
  ];
}

export function getUserOnboarding(db: Database.Database, userId: string): UserOnboardingState {
  const row = db
    .prepare('SELECT * FROM beta_user_onboarding WHERE user_id = ?')
    .get(userId) as
    | {
        user_id: string;
        preferred_markets_json: string;
        preferred_currencies_json: string;
        walkthrough_completed: number;
        watchlist_initialized: number;
        email_verified: number;
        onboarding_completed_at_utc: string | null;
        updated_at_utc: string;
      }
    | undefined;

  const nowUtc = new Date().toISOString();
  const preferredMarkets: string[] = row ? JSON.parse(row.preferred_markets_json) : ['NSE', 'NASDAQ'];
  const preferredCurrencies: string[] = row ? JSON.parse(row.preferred_currencies_json) : ['INR', 'USD'];
  const walkthroughCompleted = Boolean(row?.walkthrough_completed);
  const watchlistInitialized =
    Boolean(row?.watchlist_initialized) ||
    (db.prepare('SELECT COUNT(*) as c FROM watchlists WHERE user_id = ?').get(userId) as { c: number }).c > 0;
  const emailVerified = Boolean(row?.email_verified);

  const profileRow = db
    .prepare('SELECT consent_accepted_at_utc FROM user_account_profiles WHERE user_id = ?')
    .get(userId) as { consent_accepted_at_utc: string | null } | undefined;

  const stepsCompleted =
    (profileRow?.consent_accepted_at_utc ? 1 : 0) +
    (preferredMarkets.length > 0 && preferredCurrencies.length > 0 ? 1 : 0) +
    (watchlistInitialized ? 1 : 0) +
    (walkthroughCompleted ? 1 : 0);

  return {
    userId,
    preferredMarkets,
    preferredCurrencies,
    walkthroughCompleted,
    watchlistInitialized,
    emailVerified,
    onboardingCompletedAtUtc: row?.onboarding_completed_at_utc ?? null,
    updatedAtUtc: row?.updated_at_utc ?? nowUtc,
    progressPct: Math.round((stepsCompleted / 4) * 100),
    featureAvailability: getFeatureAvailabilityCatalog(db),
    supportContact: {
      channel: 'In-App Beta Feedback & Support Desk (beta-support@project-titan.local)',
      responseSla: 'Best-effort controlled beta triage (24–48h)',
      inAppFormSupported: true,
    },
  };
}

export function updateUserOnboarding(
  db: Database.Database,
  params: {
    user: AuthUser;
    preferredMarkets?: string[];
    preferredCurrencies?: string[];
    walkthroughCompleted?: boolean;
    initialWatchlistSymbols?: string[];
    requestId: string;
  }
): UserOnboardingState {
  const existing = getUserOnboarding(db, params.user.id);
  const markets = (params.preferredMarkets ?? existing.preferredMarkets)
    .map((m) => m.trim().toUpperCase())
    .filter((m) => VALID_MARKETS.has(m));
  const currencies = (params.preferredCurrencies ?? existing.preferredCurrencies)
    .map((c) => c.trim().toUpperCase())
    .filter((c) => VALID_CURRENCIES.has(c));

  if (markets.length === 0) throw new Error('Select at least one supported market (NSE, BSE, NYSE, NASDAQ, LSE, TSE, SGX, DFM).');
  if (currencies.length === 0) throw new Error('Select at least one supported currency (INR, USD, GBP, EUR, JPY, SGD, AED).');

  const nowUtc = new Date().toISOString();
  let watchlistInit = existing.watchlistInitialized;

  if (params.initialWatchlistSymbols && params.initialWatchlistSymbols.length > 0) {
    const insertWl = db.prepare(`
      INSERT OR IGNORE INTO watchlists (id, user_id, instrument_symbol, notes, created_at_utc)
      VALUES (?, ?, ?, ?, ?)
    `);
    for (const sym of params.initialWatchlistSymbols.slice(0, 10)) {
      const clean = sym.trim().toUpperCase();
      if (clean.length > 0 && clean.length <= 24) {
        insertWl.run(crypto.randomUUID(), params.user.id, clean, 'Added during beta onboarding', nowUtc);
        watchlistInit = true;
      }
    }
    recordBetaAnalyticsEvent(db, {
      userId: params.user.id,
      eventType: 'WATCHLIST_UPDATED',
      featureKey: 'onboarding_watchlist',
    });
  }

  const walkthrough = params.walkthroughCompleted ?? existing.walkthroughCompleted;
  const completedAt =
    existing.onboardingCompletedAtUtc ?? (walkthrough && watchlistInit ? nowUtc : null);

  db.prepare(`
    INSERT INTO beta_user_onboarding (
      user_id, preferred_markets_json, preferred_currencies_json, walkthrough_completed,
      watchlist_initialized, email_verified, onboarding_completed_at_utc, updated_at_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      preferred_markets_json = excluded.preferred_markets_json,
      preferred_currencies_json = excluded.preferred_currencies_json,
      walkthrough_completed = excluded.walkthrough_completed,
      watchlist_initialized = excluded.watchlist_initialized,
      onboarding_completed_at_utc = COALESCE(beta_user_onboarding.onboarding_completed_at_utc, excluded.onboarding_completed_at_utc),
      updated_at_utc = excluded.updated_at_utc
  `).run(
    params.user.id,
    JSON.stringify(Array.from(new Set(markets))),
    JSON.stringify(Array.from(new Set(currencies))),
    walkthrough ? 1 : 0,
    watchlistInit ? 1 : 0,
    existing.emailVerified ? 1 : 0,
    completedAt,
    nowUtc
  );

  if (completedAt && !existing.onboardingCompletedAtUtc) {
    recordBetaAnalyticsEvent(db, {
      userId: params.user.id,
      eventType: 'ONBOARDING_COMPLETED',
      featureKey: 'beta_onboarding',
    });
  }

  writeAuditLog(db, {
    eventType: 'BETA_ONBOARDING_UPDATED',
    actorId: params.user.id,
    actorRole: params.user.role,
    entityType: 'USER_ONBOARDING',
    entityId: params.user.id,
    payload: {
      preferredMarkets: markets,
      preferredCurrencies: currencies,
      walkthroughCompleted: walkthrough,
      watchlistInitialized: watchlistInit,
      completed: Boolean(completedAt),
    },
    requestId: params.requestId,
  });

  return getUserOnboarding(db, params.user.id);
}

/**
 * Records a strictly privacy-preserving analytics event using a salted SHA-256 user hash.
 * Never stores portfolio balances, holdings, symbols, or PII.
 */
export function recordBetaAnalyticsEvent(
  db: Database.Database,
  params: {
    userId: string;
    eventType: BetaAnalyticsEventType;
    featureKey: string;
    latencyMs?: number;
    statusCode?: number;
  }
): void {
  const safeFeature = params.featureKey.replace(/[^a-zA-Z0-9_:-]/g, '_').slice(0, 64);
  db.prepare(`
    INSERT INTO beta_analytics_events (id, user_id_hash, event_type, feature_key, latency_ms, status_code, created_at_utc)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    hashUserIdForAnalytics(params.userId),
    params.eventType,
    safeFeature,
    Math.max(0, Math.round(params.latencyMs ?? 0)),
    params.statusCode ?? 200,
    new Date().toISOString()
  );
}

export interface BetaAnalyticsSummary {
  generatedAtUtc: string;
  privacyGuarantee: 'HASHED_AGGREGATES_ONLY_ZERO_PORTFOLIO_VALUES_OR_HOLDINGS';
  activeUsers: {
    dau24h: number;
    wau7d: number;
    registeredUsersTotal: number;
    betaCapLimit: number;
  };
  onboarding: {
    completedCount: number;
    completionRatePct: number;
  };
  featureAdoption: Record<string, number>;
  engagement: {
    researchReportsCreated: number;
    researchReportsRevisited: number;
    watchlistUpdates: number;
    paperTradesExecuted: number;
    feedbackSubmissions: number;
    researchFeedbackSubmissions: number;
  };
  reliability: {
    applicationErrors7d: number;
    sessionFailures7d: number;
    p50LatencyMs: number;
    p95LatencyMs: number;
  };
}

export function getBetaAnalyticsSummary(db: Database.Database): BetaAnalyticsSummary {
  const now = Date.now();
  const since24h = new Date(now - 24 * 3600 * 1000).toISOString();
  const since7d = new Date(now - 7 * 24 * 3600 * 1000).toISOString();

  const dau = (
    db
      .prepare('SELECT COUNT(DISTINCT user_id_hash) as c FROM beta_analytics_events WHERE created_at_utc >= ?')
      .get(since24h) as { c: number }
  ).c;
  const wau = (
    db
      .prepare('SELECT COUNT(DISTINCT user_id_hash) as c FROM beta_analytics_events WHERE created_at_utc >= ?')
      .get(since7d) as { c: number }
  ).c;
  const totalUsers = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const completedOnboarding = (
    db.prepare('SELECT COUNT(*) as c FROM beta_user_onboarding WHERE onboarding_completed_at_utc IS NOT NULL').get() as {
      c: number;
    }
  ).c;

  const featureRows = db
    .prepare(
      'SELECT feature_key, COUNT(*) as c FROM beta_analytics_events WHERE created_at_utc >= ? GROUP BY feature_key ORDER BY c DESC LIMIT 20'
    )
    .all(since7d) as Array<{ feature_key: string; c: number }>;

  const countByType = (eventType: BetaAnalyticsEventType) =>
    (
      db
        .prepare('SELECT COUNT(*) as c FROM beta_analytics_events WHERE event_type = ? AND created_at_utc >= ?')
        .get(eventType, since7d) as { c: number }
    ).c;

  const reportsInDb = (db.prepare('SELECT COUNT(*) as c FROM research_reports').get() as { c: number }).c;
  const feedbackInDb = (db.prepare('SELECT COUNT(*) as c FROM user_feedback').get() as { c: number }).c;
  const researchFeedbackInDb = (db.prepare('SELECT COUNT(*) as c FROM research_feedback').get() as { c: number }).c;
  const paperOrdersInDb = (db.prepare('SELECT COUNT(*) as c FROM paper_orders').get() as { c: number }).c;

  const latencies = (
    db
      .prepare('SELECT latency_ms FROM beta_analytics_events WHERE latency_ms > 0 AND created_at_utc >= ? ORDER BY latency_ms ASC')
      .all(since7d) as Array<{ latency_ms: number }>
  ).map((r) => r.latency_ms);

  const percentile = (arr: number[], p: number) => {
    if (arr.length === 0) return 0;
    const idx = Math.min(arr.length - 1, Math.floor((p / 100) * arr.length));
    return arr[idx];
  };

  const config = getBetaConfig(db);

  return {
    generatedAtUtc: new Date().toISOString(),
    privacyGuarantee: 'HASHED_AGGREGATES_ONLY_ZERO_PORTFOLIO_VALUES_OR_HOLDINGS',
    activeUsers: {
      dau24h: dau,
      wau7d: wau,
      registeredUsersTotal: totalUsers,
      betaCapLimit: config.maxBetaUsers,
    },
    onboarding: {
      completedCount: completedOnboarding,
      completionRatePct: totalUsers > 0 ? Number(((completedOnboarding / totalUsers) * 100).toFixed(1)) : 0,
    },
    featureAdoption: Object.fromEntries(featureRows.map((r) => [r.feature_key, r.c])),
    engagement: {
      researchReportsCreated: Math.max(reportsInDb, countByType('RESEARCH_REPORT_CREATED')),
      researchReportsRevisited: countByType('RESEARCH_REPORT_REVISITED'),
      watchlistUpdates: countByType('WATCHLIST_UPDATED'),
      paperTradesExecuted: Math.max(paperOrdersInDb, countByType('PAPER_TRADE_EXECUTED')),
      feedbackSubmissions: Math.max(feedbackInDb, countByType('FEEDBACK_SUBMITTED')),
      researchFeedbackSubmissions: researchFeedbackInDb,
    },
    reliability: {
      applicationErrors7d: countByType('APP_ERROR'),
      sessionFailures7d: countByType('SESSION_FAILURE'),
      p50LatencyMs: percentile(latencies, 50),
      p95LatencyMs: percentile(latencies, 95),
    },
  };
}
