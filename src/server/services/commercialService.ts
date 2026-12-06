import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import { writeAuditLog, type AuthUser } from './auth.ts';

export type CommercialTierId =
  | 'FREE_RESEARCH'
  | 'ADVANCED_RESEARCH'
  | 'PROFESSIONAL_INTELLIGENCE'
  | 'INSTITUTIONAL';

export type SubscriptionStatus =
  | 'BETA_COMPLIMENTARY'
  | 'ACTIVE'
  | 'TRIALING'
  | 'GRACE_PERIOD'
  | 'CANCELLED'
  | 'SUSPENDED';

export type EntitlementMetricKey =
  | 'RESEARCH_DOSSIERS'
  | 'AI_REQUESTS'
  | 'REPORT_GENERATION'
  | 'PORTFOLIOS'
  | 'WATCHLISTS'
  | 'EXPORT_DOWNLOADS'
  | 'API_CALLS';

export interface CommercialPlanDefinition {
  tierId: CommercialTierId;
  name: string;
  audience: string;
  pricingStatus: 'PROPOSED_NOT_FINAL_PRICING';
  proposedMonthlyUsd: number | null;
  entitlements: {
    monthlyResearchDossiers: number;
    monthlyAiRequests: number;
    monthlyReportGenerations: number;
    maxPortfolios: number;
    maxWatchlistItems: number;
    historicalDataYears: number;
    advancedAnalyticsEnabled: boolean;
    exportEnabled: boolean;
    apiAccessEnabled: boolean;
  };
  notes: string;
}

export const PROPOSED_COMMERCIAL_PLANS: CommercialPlanDefinition[] = [
  {
    tierId: 'FREE_RESEARCH',
    name: 'Free Research',
    audience: 'Individual learners & beta evaluators',
    pricingStatus: 'PROPOSED_NOT_FINAL_PRICING',
    proposedMonthlyUsd: 0,
    entitlements: {
      monthlyResearchDossiers: 30,
      monthlyAiRequests: 25,
      monthlyReportGenerations: 10,
      maxPortfolios: 2,
      maxWatchlistItems: 25,
      historicalDataYears: 2,
      advancedAnalyticsEnabled: false,
      exportEnabled: true,
      apiAccessEnabled: false,
    },
    notes: 'Proposed entry tier for personal research over simulated/delayed data; no payment collected in beta.',
  },
  {
    tierId: 'ADVANCED_RESEARCH',
    name: 'Advanced Research',
    audience: 'Active self-directed multi-market researchers',
    pricingStatus: 'PROPOSED_NOT_FINAL_PRICING',
    proposedMonthlyUsd: 29,
    entitlements: {
      monthlyResearchDossiers: 250,
      monthlyAiRequests: 200,
      monthlyReportGenerations: 60,
      maxPortfolios: 10,
      maxWatchlistItems: 150,
      historicalDataYears: 5,
      advancedAnalyticsEnabled: true,
      exportEnabled: true,
      apiAccessEnabled: false,
    },
    notes: 'Proposed research tier with Digital Twin stress labs and expanded multi-agent research quotas.',
  },
  {
    tierId: 'PROFESSIONAL_INTELLIGENCE',
    name: 'Professional Intelligence',
    audience: 'Independent analysts, RIAs & quant researchers',
    pricingStatus: 'PROPOSED_NOT_FINAL_PRICING',
    proposedMonthlyUsd: 119,
    entitlements: {
      monthlyResearchDossiers: 1500,
      monthlyAiRequests: 1000,
      monthlyReportGenerations: 300,
      maxPortfolios: 50,
      maxWatchlistItems: 1000,
      historicalDataYears: 15,
      advancedAnalyticsEnabled: true,
      exportEnabled: true,
      apiAccessEnabled: true,
    },
    notes: 'Proposed professional tier with programmatic REST API access; commercial exchange display feeds billed separately once licensed.',
  },
  {
    tierId: 'INSTITUTIONAL',
    name: 'Institutional',
    audience: 'Wealth desks, family offices & research teams',
    pricingStatus: 'PROPOSED_NOT_FINAL_PRICING',
    proposedMonthlyUsd: null,
    entitlements: {
      monthlyResearchDossiers: 25000,
      monthlyAiRequests: 10000,
      monthlyReportGenerations: 5000,
      maxPortfolios: 500,
      maxWatchlistItems: 10000,
      historicalDataYears: 25,
      advancedAnalyticsEnabled: true,
      exportEnabled: true,
      apiAccessEnabled: true,
    },
    notes: 'Custom enterprise licensing, dedicated Cloud SQL isolation, SSO, and bespoke vendor data pass-through.',
  },
];

export interface UserSubscriptionRecord {
  userId: string;
  tierId: CommercialTierId;
  planName: string;
  status: SubscriptionStatus;
  billingMode: 'NO_PAYMENT_COLLECTED_BETA';
  paymentCollectionEnabled: false;
  cardStorageAllowed: false;
  gracePeriodEndsUtc: string | null;
  cancelAtPeriodEnd: boolean;
  cancelledAtUtc: string | null;
  entitlements: CommercialPlanDefinition['entitlements'];
  updatedAtUtc: string;
}

export function getCommercialPlanCatalog() {
  return {
    billingActive: false,
    paymentCollectionEnabled: false,
    paymentProviderStatus: 'UNCONFIGURED_BILLING_DISABLED_BETA',
    pricingDisclaimer:
      'All tiers and USD figures are proposed architectural plans for readiness modeling only — NOT final commercial pricing. No payments are collected and no payment card details are accepted or stored.',
    plans: PROPOSED_COMMERCIAL_PLANS,
  };
}

export function getPlanById(tierId: string): CommercialPlanDefinition {
  return PROPOSED_COMMERCIAL_PLANS.find((p) => p.tierId === tierId) ?? PROPOSED_COMMERCIAL_PLANS[0];
}

export function getUserSubscription(db: Database.Database, userId: string): UserSubscriptionRecord {
  const row = db.prepare('SELECT * FROM user_subscriptions WHERE user_id = ?').get(userId) as
    | {
        user_id: string;
        tier_id: CommercialTierId;
        status: SubscriptionStatus;
        billing_mode: 'NO_PAYMENT_COLLECTED_BETA';
        grace_period_ends_utc: string | null;
        cancel_at_period_end: number;
        cancelled_at_utc: string | null;
        updated_at_utc: string;
      }
    | undefined;

  if (!row) {
    const nowUtc = new Date().toISOString();
    const userExists = db.prepare('SELECT id FROM users WHERE id = ?').get(userId);
    if (userExists) {
      db.prepare(`
        INSERT OR IGNORE INTO user_subscriptions (
          user_id, tier_id, status, billing_mode, grace_period_ends_utc, cancel_at_period_end, cancelled_at_utc, updated_at_utc
        ) VALUES (?, 'FREE_RESEARCH', 'BETA_COMPLIMENTARY', 'NO_PAYMENT_COLLECTED_BETA', NULL, 0, NULL, ?)
      `).run(userId, nowUtc);
    }
    const plan = getPlanById('FREE_RESEARCH');
    return {
      userId,
      tierId: plan.tierId,
      planName: plan.name,
      status: 'BETA_COMPLIMENTARY',
      billingMode: 'NO_PAYMENT_COLLECTED_BETA',
      paymentCollectionEnabled: false,
      cardStorageAllowed: false,
      gracePeriodEndsUtc: null,
      cancelAtPeriodEnd: false,
      cancelledAtUtc: null,
      entitlements: plan.entitlements,
      updatedAtUtc: nowUtc,
    };
  }

  const plan = getPlanById(row.tier_id);
  return {
    userId: row.user_id,
    tierId: plan.tierId,
    planName: plan.name,
    status: row.status,
    billingMode: 'NO_PAYMENT_COLLECTED_BETA',
    paymentCollectionEnabled: false,
    cardStorageAllowed: false,
    gracePeriodEndsUtc: row.grace_period_ends_utc,
    cancelAtPeriodEnd: Boolean(row.cancel_at_period_end),
    cancelledAtUtc: row.cancelled_at_utc,
    entitlements: plan.entitlements,
    updatedAtUtc: row.updated_at_utc,
  };
}

export function updateUserSubscription(
  db: Database.Database,
  params: {
    targetUserId: string;
    tierId?: CommercialTierId;
    status?: SubscriptionStatus;
    gracePeriodDays?: number | null;
    cancelAtPeriodEnd?: boolean;
    actor: AuthUser;
    requestId: string;
  }
): UserSubscriptionRecord {
  const existing = getUserSubscription(db, params.targetUserId);
  const nextTier = params.tierId ?? existing.tierId;
  const nextStatus = params.status ?? existing.status;
  const nowUtc = new Date().toISOString();
  const graceEnds =
    params.gracePeriodDays !== undefined
      ? params.gracePeriodDays === null
        ? null
        : new Date(Date.now() + params.gracePeriodDays * 86400 * 1000).toISOString()
      : existing.gracePeriodEndsUtc;
  const cancelFlag = params.cancelAtPeriodEnd ?? existing.cancelAtPeriodEnd;
  const cancelledAt = nextStatus === 'CANCELLED' ? existing.cancelledAtUtc ?? nowUtc : null;

  db.prepare(`
    INSERT INTO user_subscriptions (
      user_id, tier_id, status, billing_mode, grace_period_ends_utc, cancel_at_period_end, cancelled_at_utc, updated_at_utc
    ) VALUES (?, ?, ?, 'NO_PAYMENT_COLLECTED_BETA', ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      tier_id = excluded.tier_id,
      status = excluded.status,
      grace_period_ends_utc = excluded.grace_period_ends_utc,
      cancel_at_period_end = excluded.cancel_at_period_end,
      cancelled_at_utc = excluded.cancelled_at_utc,
      updated_at_utc = excluded.updated_at_utc
  `).run(
    params.targetUserId,
    nextTier,
    nextStatus,
    graceEnds,
    cancelFlag ? 1 : 0,
    cancelledAt,
    nowUtc
  );

  writeAuditLog(db, {
    eventType: 'BILLING_SUBSCRIPTION_STATE_UPDATED',
    actorId: params.actor.id,
    actorRole: params.actor.role,
    entityType: 'USER_SUBSCRIPTION',
    entityId: params.targetUserId,
    payload: {
      previousTier: existing.tierId,
      previousStatus: existing.status,
      nextTier,
      nextStatus,
      gracePeriodEndsUtc: graceEnds,
      cancelAtPeriodEnd: cancelFlag,
      paymentCollected: false,
    },
    requestId: params.requestId,
  });

  return getUserSubscription(db, params.targetUserId);
}

export function currentPeriodYm(): string {
  const d = new Date();
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function recordUsageMeterEvent(
  db: Database.Database,
  params: {
    userId: string;
    metricKey: EntitlementMetricKey;
    units?: number;
    estimatedCostUsd?: number;
  }
): void {
  db.prepare(`
    INSERT INTO usage_metering_ledger (id, user_id, metric_key, units, estimated_cost_usd, period_ym, created_at_utc)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    crypto.randomUUID(),
    params.userId,
    params.metricKey,
    Math.max(1, Math.round(params.units ?? 1)),
    Number((params.estimatedCostUsd ?? 0).toFixed(6)),
    currentPeriodYm(),
    new Date().toISOString()
  );
}

export function getUserUsageSummary(db: Database.Database, userId: string) {
  const period = currentPeriodYm();
  const sub = getUserSubscription(db, userId);
  const rows = db
    .prepare(
      'SELECT metric_key, COALESCE(SUM(units), 0) as total_units, COALESCE(SUM(estimated_cost_usd), 0) as total_cost FROM usage_metering_ledger WHERE user_id = ? AND period_ym = ? GROUP BY metric_key'
    )
    .all(userId, period) as Array<{ metric_key: string; total_units: number; total_cost: number }>;

  const usageByMetric: Record<string, { used: number; estimatedCostUsd: number }> = {};
  for (const r of rows) {
    usageByMetric[r.metric_key] = {
      used: Number(r.total_units),
      estimatedCostUsd: Number(Number(r.total_cost).toFixed(6)),
    };
  }

  return {
    userId,
    periodYm: period,
    subscription: sub,
    usageByMetric,
    entitlementLimits: sub.entitlements,
  };
}

export function checkFeatureEntitlement(
  db: Database.Database,
  params: {
    userId: string;
    feature: 'API_ACCESS' | 'ADVANCED_ANALYTICS' | 'EXPORT' | 'AI_REQUESTS' | 'REPORT_GENERATION' | 'RESEARCH_DOSSIERS';
  }
): { allowed: boolean; reason: string; tierId: CommercialTierId; status: SubscriptionStatus; used?: number; limit?: number } {
  const sub = getUserSubscription(db, params.userId);

  if (sub.status === 'SUSPENDED' || sub.status === 'CANCELLED') {
    return {
      allowed: false,
      reason: `Subscription status is ${sub.status}; feature access is restricted.`,
      tierId: sub.tierId,
      status: sub.status,
    };
  }

  if (sub.status === 'GRACE_PERIOD' && sub.gracePeriodEndsUtc && new Date(sub.gracePeriodEndsUtc).getTime() < Date.now()) {
    return {
      allowed: false,
      reason: 'Subscription grace period expired.',
      tierId: sub.tierId,
      status: sub.status,
    };
  }

  if (params.feature === 'API_ACCESS') {
    return {
      allowed: sub.entitlements.apiAccessEnabled,
      reason: sub.entitlements.apiAccessEnabled ? 'Included in tier' : `API access requires Professional Intelligence or Institutional tier (current: ${sub.tierId}).`,
      tierId: sub.tierId,
      status: sub.status,
    };
  }
  if (params.feature === 'ADVANCED_ANALYTICS') {
    return {
      allowed: sub.entitlements.advancedAnalyticsEnabled,
      reason: sub.entitlements.advancedAnalyticsEnabled ? 'Included in tier' : `Advanced analytics requires Advanced Research tier or higher.`,
      tierId: sub.tierId,
      status: sub.status,
    };
  }
  if (params.feature === 'EXPORT') {
    return {
      allowed: sub.entitlements.exportEnabled,
      reason: 'Included in tier',
      tierId: sub.tierId,
      status: sub.status,
    };
  }

  const period = currentPeriodYm();
  const row = db
    .prepare(
      'SELECT COALESCE(SUM(units), 0) as total_units FROM usage_metering_ledger WHERE user_id = ? AND period_ym = ? AND metric_key = ?'
    )
    .get(params.userId, period, params.feature) as { total_units: number };
  const used = Number(row.total_units);
  const limit =
    params.feature === 'AI_REQUESTS'
      ? sub.entitlements.monthlyAiRequests
      : params.feature === 'REPORT_GENERATION'
        ? sub.entitlements.monthlyReportGenerations
        : sub.entitlements.monthlyResearchDossiers;

  return {
    allowed: used < limit,
    reason: used < limit ? `Within monthly quota (${used}/${limit})` : `Monthly quota exhausted (${used}/${limit}) for ${params.feature}.`,
    tierId: sub.tierId,
    status: sub.status,
    used,
    limit,
  };
}

/**
 * Computes transparent per-user operating cost & contribution margin separating:
 * - ACTUAL MEASURED costs (from ai_telemetry & usage_metering_ledger)
 * - EXPLICITLY LABELED ASSUMED infrastructure estimates (Cloud Run, Cloud SQL, storage, background jobs)
 */
export function getUnitEconomicsSnapshot(db: Database.Database) {
  const period = currentPeriodYm();
  const activeUsers = Math.max(1, (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c);
  const measuredAiUsd = Number(
    ((db.prepare('SELECT COALESCE(SUM(estimated_cost_usd), 0) as c FROM ai_telemetry').get() as { c: number }).c).toFixed(6)
  );
  const measuredUsageUsd = Number(
    (
      (
        db
          .prepare('SELECT COALESCE(SUM(estimated_cost_usd), 0) as c FROM usage_metering_ledger WHERE period_ym = ?')
          .get(period) as { c: number }
      ).c
    ).toFixed(6)
  );

  // Explicitly labeled infrastructure assumptions for a low-volume controlled beta on GCP asia-southeast1
  const assumedInfraMonthlyUsd = {
    hostingCloudRunUsd: { amount: 18.0, basis: 'ASSUMED_ESTIMATE (Cloud Run gen2 scale-to-zero, 1GiB RAM, beta traffic)' },
    databaseCloudSqlUsd: { amount: 25.0, basis: 'ASSUMED_ESTIMATE (Cloud SQL PostgreSQL Developer/scale-to-zero + backups)' },
    objectStorageAndBackupsUsd: { amount: 2.5, basis: 'ASSUMED_ESTIMATE (Cloud Storage checksummed backup archives)' },
    backgroundWorkersUsd: { amount: 5.0, basis: 'ASSUMED_ESTIMATE (Scheduled alert/eval worker runs)' },
    marketDataCommercialUsd: { amount: 0.0, basis: 'MEASURED_ACTUAL ($0 — commercial feeds uncontracted/disabled in beta)' },
  };

  const totalMeasuredVariableUsd = Number((measuredAiUsd + measuredUsageUsd).toFixed(6));
  const totalAssumedFixedUsd = Number(
    (
      assumedInfraMonthlyUsd.hostingCloudRunUsd.amount +
      assumedInfraMonthlyUsd.databaseCloudSqlUsd.amount +
      assumedInfraMonthlyUsd.objectStorageAndBackupsUsd.amount +
      assumedInfraMonthlyUsd.backgroundWorkersUsd.amount
    ).toFixed(2)
  );
  const totalEstimatedMonthlyCostUsd = Number((totalMeasuredVariableUsd + totalAssumedFixedUsd).toFixed(2));
  const estimatedCostPerUserUsd = Number((totalEstimatedMonthlyCostUsd / activeUsers).toFixed(2));

  const illustrativeAdvancedPrice = 29;
  const illustrativeContributionMarginPct = Number(
    (((illustrativeAdvancedPrice - estimatedCostPerUserUsd) / illustrativeAdvancedPrice) * 100).toFixed(1)
  );

  return {
    periodYm: period,
    billingStatus: 'NO_REVENUE_COLLECTED_BETA',
    registeredUsersCount: activeUsers,
    measuredCosts: {
      aiProviderTelemetryUsd: measuredAiUsd,
      meteredUsageLedgerUsd: measuredUsageUsd,
      marketDataVendorUsd: 0,
      totalMeasuredVariableUsd,
    },
    assumedInfrastructureCosts: assumedInfraMonthlyUsd,
    totals: {
      totalAssumedFixedMonthlyUsd: totalAssumedFixedUsd,
      totalEstimatedMonthlyOperatingCostUsd: totalEstimatedMonthlyCostUsd,
      estimatedOperatingCostPerRegisteredUserUsd: estimatedCostPerUserUsd,
    },
    illustrativeMarginModel: {
      referenceProposedTier: 'ADVANCED_RESEARCH ($29/mo proposed)',
      estimatedContributionMarginPct: illustrativeContributionMarginPct,
      disclaimer:
        'Illustrative model combining actual measured AI/usage costs with explicitly labeled assumed GCP beta infrastructure costs. Not audited accounting or live commercial revenue.',
    },
  };
}
