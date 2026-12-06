import type Database from 'better-sqlite3';
import { writeAuditLog, type AuthUser } from './auth.ts';
import { getBetaAnalyticsSummary } from './betaProgramService.ts';
import { getObservabilitySnapshot } from './observability.ts';
import { listProviderEntitlements } from './providerActivation.ts';

export interface BetaPilotCohort {
  cohortCode: string;
  displayName: string;
  pilotStatus: 'PREPARED' | 'ACTIVE' | 'PAUSED_INCIDENT' | 'CLOSED';
  maxUsers: number;
  autoExpandBlocked: true;
  requireStagingValidated: boolean;
  requireSecurityReadiness: boolean;
  consentVersion: string;
  termsVersion: string;
  incidentStopActive: boolean;
  incidentStopReason: string;
  suspendedCapabilities: string[];
  updatedBy: string;
  updatedAtUtc: string;
}

const DEFAULT_COHORT_CODE = 'pilot-cohort-01';

function ensureSeededPilotCohort(db: Database.Database): void {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO beta_pilot_cohorts (
      cohort_code, display_name, pilot_status, max_users, auto_expand_blocked,
      require_staging_validated, require_security_readiness, consent_version, terms_version,
      incident_stop_active, incident_stop_reason, suspended_capabilities_json, updated_by, updated_at_utc
    ) VALUES (?, ?, 'PREPARED', 25, 1, 1, 1, 'v1.15-pilot', 'v1.15-pilot', 0, '', '[]', 'SYSTEM', ?)
  `).run(DEFAULT_COHORT_CODE, 'Controlled Global Pilot Cohort 01 (Opt-In, Invite-Only)', now);
}

export function getPilotCohortState(db: Database.Database, cohortCode = DEFAULT_COHORT_CODE): BetaPilotCohort {
  ensureSeededPilotCohort(db);
  const row = db
    .prepare('SELECT * FROM beta_pilot_cohorts WHERE cohort_code = ?')
    .get(cohortCode) as Record<string, unknown> | undefined;

  if (!row) {
    throw new Error(`PILOT_COHORT_NOT_FOUND: ${cohortCode}`);
  }

  return {
    cohortCode: String(row.cohort_code),
    displayName: String(row.display_name),
    pilotStatus: String(row.pilot_status) as BetaPilotCohort['pilotStatus'],
    maxUsers: Number(row.max_users),
    autoExpandBlocked: true,
    requireStagingValidated: Boolean(row.require_staging_validated),
    requireSecurityReadiness: Boolean(row.require_security_readiness),
    consentVersion: String(row.consent_version),
    termsVersion: String(row.terms_version),
    incidentStopActive: Boolean(row.incident_stop_active),
    incidentStopReason: String(row.incident_stop_reason ?? ''),
    suspendedCapabilities: JSON.parse(String(row.suspended_capabilities_json || '[]')) as string[],
    updatedBy: String(row.updated_by),
    updatedAtUtc: String(row.updated_at_utc),
  };
}

export function triggerPilotIncidentStop(
  db: Database.Database,
  params: {
    cohortCode?: string;
    reason: string;
    suspendedCapabilities: string[];
    actor: AuthUser;
    requestId: string;
  }
): BetaPilotCohort {
  const cohortCode = params.cohortCode ?? DEFAULT_COHORT_CODE;
  ensureSeededPilotCohort(db);
  const now = new Date().toISOString();
  const caps = Array.from(new Set(params.suspendedCapabilities.map((c) => c.trim().toUpperCase()).filter(Boolean)));

  db.prepare(`
    UPDATE beta_pilot_cohorts
    SET pilot_status = 'PAUSED_INCIDENT',
        incident_stop_active = 1,
        incident_stop_reason = ?,
        suspended_capabilities_json = ?,
        auto_expand_blocked = 1,
        updated_by = ?,
        updated_at_utc = ?
    WHERE cohort_code = ?
  `).run(params.reason.trim().slice(0, 500), JSON.stringify(caps), params.actor.email, now, cohortCode);

  writeAuditLog(db, {
    eventType: 'PILOT_INCIDENT_STOP_TRIGGERED',
    actorId: params.actor.id,
    actorRole: params.actor.role,
    entityType: 'BETA_PILOT_COHORT',
    entityId: cohortCode,
    payload: { reason: params.reason, suspendedCapabilities: caps },
    requestId: params.requestId,
  });

  return getPilotCohortState(db, cohortCode);
}

export function clearPilotIncidentStop(
  db: Database.Database,
  params: {
    cohortCode?: string;
    nextStatus?: 'PREPARED' | 'ACTIVE';
    actor: AuthUser;
    requestId: string;
  }
): BetaPilotCohort {
  const cohortCode = params.cohortCode ?? DEFAULT_COHORT_CODE;
  ensureSeededPilotCohort(db);
  const now = new Date().toISOString();
  const status = params.nextStatus ?? 'PREPARED';

  db.prepare(`
    UPDATE beta_pilot_cohorts
    SET pilot_status = ?,
        incident_stop_active = 0,
        incident_stop_reason = '',
        suspended_capabilities_json = '[]',
        auto_expand_blocked = 1,
        updated_by = ?,
        updated_at_utc = ?
    WHERE cohort_code = ?
  `).run(status, params.actor.email, now, cohortCode);

  writeAuditLog(db, {
    eventType: 'PILOT_INCIDENT_STOP_CLEARED',
    actorId: params.actor.id,
    actorRole: params.actor.role,
    entityType: 'BETA_PILOT_COHORT',
    entityId: cohortCode,
    payload: { nextStatus: status },
    requestId: params.requestId,
  });

  return getPilotCohortState(db, cohortCode);
}

/**
 * Returns all 10 Milestone 15 Pilot Monitoring KPIs while strictly excluding portfolio balances,
 * holdings, credentials, and personal financial information.
 */
export function getPilotMonitoringDashboard(db: Database.Database) {
  const cohort = getPilotCohortState(db);
  const analytics = getBetaAnalyticsSummary(db);
  const obs = getObservabilitySnapshot(db);

  const totalUsers = (db.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c;
  const onboardedUsers = (
    db.prepare('SELECT COUNT(*) AS c FROM beta_user_onboarding WHERE walkthrough_completed = 1').get() as { c: number }
  ).c;
  const riskRejections = (
    db
      .prepare("SELECT COUNT(*) AS c FROM audit_logs WHERE event_type LIKE '%RISK%BLOCK%' OR event_type LIKE '%DENIED%'")
      .get() as { c: number }
  ).c;
  const incorrectOutputReports = (
    db
      .prepare("SELECT COUNT(*) AS c FROM research_feedback WHERE TRIM(incorrect_statement_note) != ''")
      .get() as { c: number }
  ).c;
  const openSupportItems = (
    db.prepare("SELECT COUNT(*) AS c FROM user_feedback WHERE status != 'RESOLVED'").get() as { c: number }
  ).c;
  const reproducibleReports = (db.prepare('SELECT COUNT(*) AS c FROM research_reports').get() as { c: number }).c;
  const staleInstruments = (
    db.prepare("SELECT COUNT(*) AS c FROM data_quality_events WHERE issue_type LIKE '%STALE%'").get() as { c: number }
  ).c;
  const totalInstruments = (db.prepare('SELECT COUNT(*) AS c FROM instruments').get() as { c: number }).c;

  const totalHttpRequests = Math.max(1, obs.counters.httpRequestsTotal);
  const serverErrors5xx = obs.counters.httpErrorsTotal;
  const apiReliabilityPct = Number((((totalHttpRequests - serverErrors5xx) / totalHttpRequests) * 100).toFixed(2));

  return {
    cohort,
    realExternalUsersOnboarded: false,
    inviteExpansionPolicy: 'MANUAL_ADMIN_APPROVAL_ONLY_NO_AUTO_EXPAND',
    privacyGuarantee: 'NO_PORTFOLIO_BALANCES_HOLDINGS_CREDENTIALS_OR_PII_COLLECTED',
    paperTradingIsolatedFromLiveBroker: true,
    metrics: {
      successfulOnboarding: {
        completedCount: onboardedUsers,
        totalAccounts: totalUsers,
        completionRatePct: totalUsers > 0 ? Number(((onboardedUsers / totalUsers) * 100).toFixed(1)) : 0,
      },
      activeUsers: {
        dauHashed: analytics.activeUsers.dau24h,
        wauHashed: analytics.activeUsers.wau7d,
      },
      apiReliabilityPct,
      applicationCrashes5xx: serverErrors5xx,
      dataFreshnessAndQuality: {
        totalInstruments,
        staleBeyond24hCount: staleInstruments,
        activeMode: 'SIMULATED_RESEARCH',
      },
      aiAgentFailures: obs.counters.aiErrorsTotal,
      researchReportReproducibility: {
        savedVersionedReports: reproducibleReports,
        reproducibilityMetadataRequired: true,
      },
      riskGuardianRejections: riskRejections,
      userReportedIncorrectOutputs: incorrectOutputReports,
      supportResponseMetrics: {
        openSupportTickets: openSupportItems,
        targetFirstResponseHours: 24,
      },
    },
    capturedAtUtc: new Date().toISOString(),
  };
}

export interface LegalComplianceReviewRecord {
  id: string;
  jurisdiction: string;
  regulatoryDomain: string;
  requirementSummary: string;
  titanCurrentPosture: string;
  reviewStatus: 'PENDING_QUALIFIED_LEGAL_REVIEW' | 'IN_COUNSEL_REVIEW' | 'APPROVED_WITH_CONDITIONS' | 'BLOCKED_REQUIRES_LICENSE';
  blockingForLiveLaunch: boolean;
  counselNotes: string;
  updatedAtUtc: string;
}

const DEFAULT_LEGAL_MATRIX: Array<Omit<LegalComplianceReviewRecord, 'updatedAtUtc'>> = [
  {
    id: 'leg-in-advisory',
    jurisdiction: 'INDIA',
    regulatoryDomain: 'RESEARCH_AND_ADVISORY_BOUNDARY',
    requirementSummary: 'SEBI Research Analyst (RA) vs Investment Adviser (IA) Regulations — distinguish impersonal research tools from personalized advice.',
    titanCurrentPosture: 'Impersonal research & educational analytics only; zero personalized fiduciary advice.',
    reviewStatus: 'PENDING_QUALIFIED_LEGAL_REVIEW',
    blockingForLiveLaunch: true,
    counselNotes: 'Requires Indian securities counsel opinion before public monetization.',
  },
  {
    id: 'leg-in-algo',
    jurisdiction: 'INDIA',
    regulatoryDomain: 'BROKER_EXCHANGE_AND_RETAIL_ALGO',
    requirementSummary: 'SEBI 2025 Retail Algorithmic Trading circular (exchange algo ID, static IP, broker approval, API order governance).',
    titanCurrentPosture: 'Real-money broker execution hard-disabled; paper trading simulation only.',
    reviewStatus: 'BLOCKED_REQUIRES_LICENSE',
    blockingForLiveLaunch: true,
    counselNotes: 'Do not enable Indian broker execution without exchange/broker algo approval.',
  },
  {
    id: 'leg-in-data-privacy',
    jurisdiction: 'INDIA',
    regulatoryDomain: 'DATA_LICENSING_PRIVACY_AND_TAX',
    requirementSummary: 'NSE/BSE authorized vendor redistribution agreement, DPDP Act 2023 consent/grievance officer, and India FY tax disclaimer.',
    titanCurrentPosture: 'Unlicensed NSE/BSE feeds fail closed (HTTP 412); privacy export/delete implemented; tax outputs explicitly labeled estimates.',
    reviewStatus: 'PENDING_QUALIFIED_LEGAL_REVIEW',
    blockingForLiveLaunch: true,
    counselNotes: 'Sign commercial NSE/BSE vendor agreement and appoint DPDP grievance officer before GA.',
  },
  {
    id: 'leg-us-advisory',
    jurisdiction: 'UNITED_STATES',
    regulatoryDomain: 'RESEARCH_AND_ADVISORY_BOUNDARY',
    requirementSummary: 'SEC Investment Advisers Act of 1940 publisher exemption boundaries & FINRA Rule 2210 communications.',
    titanCurrentPosture: 'Deterministic calculations & impersonal research dossiers; no guaranteed performance claims.',
    reviewStatus: 'PENDING_QUALIFIED_LEGAL_REVIEW',
    blockingForLiveLaunch: true,
    counselNotes: 'Obtain US securities counsel review of AI-assisted research summaries and marketing copy.',
  },
  {
    id: 'leg-us-data-privacy',
    jurisdiction: 'UNITED_STATES',
    regulatoryDomain: 'DATA_LICENSING_PRIVACY_AND_TAX',
    requirementSummary: 'US SIP (CTA/UTP/NASDAQ) commercial display & redistribution rights, CCPA/CPRA privacy rights, IRS tax estimation disclaimer.',
    titanCurrentPosture: 'US commercial feed adapter disabled (HTTP 412); CCPA export/deletion workflows active; tax estimates clearly disclaimed.',
    reviewStatus: 'PENDING_QUALIFIED_LEGAL_REVIEW',
    blockingForLiveLaunch: true,
    counselNotes: 'Execute commercial vendor license with display/redistribution addendum before live US quotes.',
  },
  {
    id: 'leg-eu-uk-perimeter',
    jurisdiction: 'EU_AND_UK',
    regulatoryDomain: 'GDPR_MIFID_FCA_AND_AI_ACT',
    requirementSummary: 'GDPR/UK GDPR DPA & DPIA, FCA financial promotion restrictions, MiFID II investment research perimeter, EU AI Act transparency.',
    titanCurrentPosture: 'AI outputs labeled with provenance; privacy-safe hashed telemetry; no live brokerage or paid promotion.',
    reviewStatus: 'PENDING_QUALIFIED_LEGAL_REVIEW',
    blockingForLiveLaunch: true,
    counselNotes: 'Complete DPIA, DPA with cloud subprocessors, and FCA/MiFID perimeter memo prior to EU/UK launch.',
  },
  {
    id: 'leg-sg-uae-expansion',
    jurisdiction: 'SINGAPORE_AND_UAE',
    regulatoryDomain: 'MAS_AND_DFSA_EXPANSION_PERIMETER',
    requirementSummary: 'MAS Financial Advisers Act (SG) & DFSA/SCA (UAE) research tool boundaries and SGX/DFM data licensing.',
    titanCurrentPosture: 'Global expansion adapter disabled (HTTP 412); research sandbox only.',
    reviewStatus: 'PENDING_QUALIFIED_LEGAL_REVIEW',
    blockingForLiveLaunch: true,
    counselNotes: 'Deferred until Phase 2 regional expansion after India/US counsel sign-off.',
  },
];

function ensureSeededLegalMatrix(db: Database.Database): void {
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT OR IGNORE INTO legal_compliance_reviews (
      id, jurisdiction, regulatory_domain, requirement_summary, titan_current_posture,
      review_status, blocking_for_live_launch, counsel_notes, updated_at_utc
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const item of DEFAULT_LEGAL_MATRIX) {
    stmt.run(
      item.id,
      item.jurisdiction,
      item.regulatoryDomain,
      item.requirementSummary,
      item.titanCurrentPosture,
      item.reviewStatus,
      item.blockingForLiveLaunch ? 1 : 0,
      item.counselNotes,
      now
    );
  }
}

export function getLegalComplianceMatrix(db: Database.Database) {
  ensureSeededLegalMatrix(db);
  const rows = db
    .prepare('SELECT * FROM legal_compliance_reviews ORDER BY jurisdiction ASC, id ASC')
    .all() as Array<Record<string, unknown>>;

  const items: LegalComplianceReviewRecord[] = rows.map((r) => ({
    id: String(r.id),
    jurisdiction: String(r.jurisdiction),
    regulatoryDomain: String(r.regulatory_domain),
    requirementSummary: String(r.requirement_summary),
    titanCurrentPosture: String(r.titan_current_posture),
    reviewStatus: String(r.review_status) as LegalComplianceReviewRecord['reviewStatus'],
    blockingForLiveLaunch: Boolean(r.blocking_for_live_launch),
    counselNotes: String(r.counsel_notes ?? ''),
    updatedAtUtc: String(r.updated_at_utc),
  }));

  return {
    regulatoryCertificationClaimed: false,
    realMoneyBrokerExecutionDisabled: true,
    paymentCollectionDisabled: true,
    cardStorageDisabled: true,
    paidCommercialTiersActive: false,
    unlicensedMarketDataBlocked: true,
    guaranteedPerformanceClaimed: false,
    blockingItemsCount: items.filter((i) => i.blockingForLiveLaunch && i.reviewStatus !== 'APPROVED_WITH_CONDITIONS').length,
    items,
  };
}

export function getMarketDataLicensingMatrix(db: Database.Database) {
  const entitlements = listProviderEntitlements(db);
  return {
    failClosedHttpStatus: 412,
    failClosedErrorCode: 'PROVIDER_NOT_AUTHORIZED',
    commercialLicenseObtained: false,
    activeMode: 'SIMULATED_RESEARCH',
    entitlements,
    vendorEvaluations: [
      {
        region: 'INDIA',
        vendorCandidates: ['NSE Data & Analytics Authorized Redistributors (TrueData, Global Datafeeds, Accelpix)', 'BSE InfoTech Authorized Vendors'],
        coverage: 'NSE/BSE Cash Equities, F&O, Indices',
        historicalVsRealtimeSeparated: true,
        exchangeRedistributionRequired: true,
        indicativeMonthlyEstimateUsd: '$400 - $2,500+/mo (ESTIMATE ONLY — exchange display + redistribution fees depend on user count)',
        status: 'BLOCKED_EXTERNAL',
      },
      {
        region: 'UNITED_STATES',
        vendorCandidates: ['Massive / Polygon.io Commercial Plan', 'Databento', 'IEX / Nasdaq Basic via Authorized Redistributor'],
        coverage: 'NYSE/NASDAQ Equities, ETFs, Options, Corporate Actions',
        historicalVsRealtimeSeparated: true,
        exchangeRedistributionRequired: true,
        indicativeMonthlyEstimateUsd: '$200 - $2,000+/mo (ESTIMATE ONLY — commercial display + SIP fees required for external users)',
        status: 'BLOCKED_EXTERNAL',
      },
      {
        region: 'GLOBAL_EXPANSION',
        vendorCandidates: ['Twelve Data Enterprise', 'Finnhub Commercial', 'EODHD Commercial (EOD Historical)'],
        coverage: 'LSE, TSE, SGX, DFM, Global FX & Commodities',
        historicalVsRealtimeSeparated: true,
        exchangeRedistributionRequired: true,
        indicativeMonthlyEstimateUsd: '$300 - $1,500+/mo (ESTIMATE ONLY — varies by exchange redistribution riders)',
        status: 'BLOCKED_EXTERNAL',
      },
    ],
  };
}
