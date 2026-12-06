import {
  boolean,
  char,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/**
 * PROJECT TITAN — Canonical PostgreSQL Drizzle Schema
 * Exact 51-table parity with SQLite WAL + Cloud SQL PostgreSQL 18.6 native types
 * (NUMERIC for decimal-safe finance, TIMESTAMPTZ, JSONB, BOOLEAN, and Firebase Auth UID support).
 */

export const schemaMigrations = pgTable('schema_migrations', {
  version: text('version').primaryKey(),
  appliedAtUtc: timestamp('applied_at_utc', { withTimezone: true }).notNull().defaultNow(),
  checksum: text('checksum').notNull(),
});

export const users = pgTable('users', {
  id: text('id').primaryKey(),
  uid: text('uid').unique(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull(),
  passwordHash: text('password_hash').notNull(),
  passwordSalt: text('password_salt').notNull(),
  mfaEnabled: boolean('mfa_enabled').notNull().default(false),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable('sessions', {
  tokenHash: text('token_hash').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
  expiresAtUtc: timestamp('expires_at_utc', { withTimezone: true }).notNull(),
  revokedAtUtc: timestamp('revoked_at_utc', { withTimezone: true }),
});

export const exchanges = pgTable('exchanges', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  country: text('country').notNull(),
  region: text('region').notNull(),
  currency: char('currency', { length: 3 }).notNull(),
  timezone: text('timezone').notNull(),
  openTimeLocal: text('open_time_local').notNull(),
  closeTimeLocal: text('close_time_local').notNull(),
  tier: text('tier').notNull(),
  coverageStatus: text('coverage_status').notNull(),
  holidaysJson: jsonb('holidays_json').notNull().default([]),
});

export const instruments = pgTable(
  'instruments',
  {
    id: text('id').primaryKey(),
    symbol: text('symbol').notNull(),
    canonicalName: text('canonical_name').notNull(),
    exchangeCode: text('exchange_code')
      .notNull()
      .references(() => exchanges.code),
    assetClass: text('asset_class').notNull(),
    subClass: text('sub_class').notNull(),
    sector: text('sector').notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    country: text('country').notNull(),
    isin: text('isin'),
    lotSize: integer('lot_size').notNull().default(1),
    tickSize: numeric('tick_size', { precision: 18, scale: 6 }).notNull().default('0.01'),
    lastPrice: numeric('last_price', { precision: 20, scale: 6 }).notNull(),
    prevClose: numeric('prev_close', { precision: 20, scale: 6 }).notNull(),
    dayHigh: numeric('day_high', { precision: 20, scale: 6 }).notNull(),
    dayLow: numeric('day_low', { precision: 20, scale: 6 }).notNull(),
    volume20dAvg: numeric('volume_20d_avg', { precision: 20, scale: 2 }).notNull(),
    marketCapUsdBn: numeric('market_cap_usd_bn', { precision: 20, scale: 4 }),
    dataMode: text('data_mode').notNull(),
    providerId: text('provider_id').notNull(),
    asOfUtc: timestamp('as_of_utc', { withTimezone: true }).notNull(),
    metadataJson: jsonb('metadata_json').notNull().default({}),
  },
  (table) => [
    index('idx_pg_instruments_asset_exchange').on(table.assetClass, table.exchangeCode),
    index('idx_pg_instruments_symbol').on(table.symbol),
  ]
);

export const ohlcvBars = pgTable(
  'ohlcv_bars',
  {
    instrumentId: text('instrument_id')
      .notNull()
      .references(() => instruments.id, { onDelete: 'cascade' }),
    barDate: date('bar_date').notNull(),
    open: numeric('open', { precision: 20, scale: 6 }).notNull(),
    high: numeric('high', { precision: 20, scale: 6 }).notNull(),
    low: numeric('low', { precision: 20, scale: 6 }).notNull(),
    close: numeric('close', { precision: 20, scale: 6 }).notNull(),
    volume: numeric('volume', { precision: 20, scale: 2 }).notNull(),
    availableAtUtc: timestamp('available_at_utc', { withTimezone: true }).notNull(),
    dataMode: text('data_mode').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.instrumentId, table.barDate] }),
    index('idx_pg_ohlcv_pit').on(table.instrumentId, table.barDate, table.availableAtUtc),
  ]
);

export const fundamentals = pgTable('fundamentals', {
  id: text('id').primaryKey(),
  instrumentId: text('instrument_id')
    .notNull()
    .references(() => instruments.id, { onDelete: 'cascade' }),
  periodEnd: date('period_end').notNull(),
  availableAtUtc: timestamp('available_at_utc', { withTimezone: true }).notNull(),
  revenueBn: numeric('revenue_bn', { precision: 20, scale: 4 }),
  netIncomeBn: numeric('net_income_bn', { precision: 20, scale: 4 }),
  eps: numeric('eps', { precision: 20, scale: 4 }),
  peRatio: numeric('pe_ratio', { precision: 14, scale: 4 }),
  pbRatio: numeric('pb_ratio', { precision: 14, scale: 4 }),
  evEbitda: numeric('ev_ebitda', { precision: 14, scale: 4 }),
  roePct: numeric('roe_pct', { precision: 10, scale: 4 }),
  debtToEquity: numeric('debt_to_equity', { precision: 14, scale: 4 }),
  dividendYieldPct: numeric('dividend_yield_pct', { precision: 10, scale: 4 }),
  freeCashFlowBn: numeric('free_cash_flow_bn', { precision: 20, scale: 4 }),
  creditRating: text('credit_rating'),
  expenseRatioPct: numeric('expense_ratio_pct', { precision: 10, scale: 4 }),
  aumBn: numeric('aum_bn', { precision: 20, scale: 4 }),
  trackingErrorPct: numeric('tracking_error_pct', { precision: 10, scale: 4 }),
  provenance: text('provenance').notNull(),
});

export const corporateActions = pgTable('corporate_actions', {
  id: text('id').primaryKey(),
  instrumentId: text('instrument_id')
    .notNull()
    .references(() => instruments.id, { onDelete: 'cascade' }),
  actionType: text('action_type').notNull(),
  exDate: date('ex_date').notNull(),
  description: text('description').notNull(),
  value: numeric('value', { precision: 20, scale: 6 }),
  currency: char('currency', { length: 3 }).notNull(),
  source: text('source').notNull(),
  publishedAtUtc: timestamp('published_at_utc', { withTimezone: true }).notNull(),
});

export const portfolios = pgTable(
  'portfolios',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    name: text('name').notNull(),
    baseCurrency: char('base_currency', { length: 3 }).notNull().default('USD'),
    cashUsd: numeric('cash_usd', { precision: 20, scale: 4 }).notNull().default('100000'),
    benchmarkSymbol: text('benchmark_symbol').notNull().default('SPY'),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_pg_portfolios_user').on(table.userId)]
);

export const holdings = pgTable(
  'holdings',
  {
    id: text('id').primaryKey(),
    portfolioId: text('portfolio_id')
      .notNull()
      .references(() => portfolios.id, { onDelete: 'cascade' }),
    instrumentId: text('instrument_id')
      .notNull()
      .references(() => instruments.id),
    quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
    avgCost: numeric('avg_cost', { precision: 20, scale: 6 }).notNull(),
    currency: char('currency', { length: 3 }).notNull(),
    updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull(),
  },
  (table) => [uniqueIndex('uq_pg_holdings_portfolio_inst').on(table.portfolioId, table.instrumentId)]
);

export const taxLots = pgTable('tax_lots', {
  id: text('id').primaryKey(),
  portfolioId: text('portfolio_id')
    .notNull()
    .references(() => portfolios.id, { onDelete: 'cascade' }),
  instrumentId: text('instrument_id')
    .notNull()
    .references(() => instruments.id),
  acquiredDate: date('acquired_date').notNull(),
  quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
  costBasisPerUnit: numeric('cost_basis_per_unit', { precision: 20, scale: 6 }).notNull(),
  currency: char('currency', { length: 3 }).notNull(),
  jurisdiction: text('jurisdiction').notNull().default('INDIA_FY2025_26'),
  status: text('status').notNull().default('OPEN'),
});

export const riskRules = pgTable('risk_rules', {
  id: text('id').primaryKey(),
  maxTradeRiskPct: numeric('max_trade_risk_pct', { precision: 8, scale: 4 }).notNull().default('1.5'),
  dailyLossLimitPct: numeric('daily_loss_limit_pct', { precision: 8, scale: 4 }).notNull().default('3.0'),
  maxDrawdownPct: numeric('max_drawdown_pct', { precision: 8, scale: 4 }).notNull().default('12.0'),
  maxPositionPct: numeric('max_position_pct', { precision: 8, scale: 4 }).notNull().default('15.0'),
  maxSectorPct: numeric('max_sector_pct', { precision: 8, scale: 4 }).notNull().default('35.0'),
  maxAssetClassPct: numeric('max_asset_class_pct', { precision: 8, scale: 4 }).notNull().default('80.0'),
  maxCurrencyExposurePct: numeric('max_currency_exposure_pct', { precision: 8, scale: 4 }).notNull().default('85.0'),
  maxAdvParticipationPct: numeric('max_adv_participation_pct', { precision: 8, scale: 4 }).notNull().default('2.0'),
  maxDataAgeSeconds: integer('max_data_age_seconds').notNull().default(900),
  killSwitchActive: boolean('kill_switch_active').notNull().default(false),
  capitalPreservationMode: boolean('capital_preservation_mode').notNull().default(false),
  allowDerivativesLive: boolean('allow_derivatives_live').notNull().default(false),
  updatedBy: text('updated_by').notNull(),
  updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull(),
});

export const riskDecisions = pgTable('risk_decisions', {
  id: text('id').primaryKey(),
  portfolioId: text('portfolio_id').notNull(),
  instrumentId: text('instrument_id').notNull(),
  approved: boolean('approved').notNull(),
  status: text('status').notNull(),
  recommendedMaxQty: numeric('recommended_max_qty', { precision: 20, scale: 4 }).notNull(),
  estimatedOrderValueUsd: numeric('estimated_order_value_usd', { precision: 20, scale: 4 }).notNull(),
  estimatedTradeRiskPct: numeric('estimated_trade_risk_pct', { precision: 10, scale: 4 }).notNull(),
  checksJson: jsonb('checks_json').notNull(),
  evaluatedAtUtc: timestamp('evaluated_at_utc', { withTimezone: true }).notNull(),
});

export const orderApprovals = pgTable('order_approvals', {
  approvalId: text('approval_id').primaryKey(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  portfolioId: text('portfolio_id')
    .notNull()
    .references(() => portfolios.id),
  instrumentId: text('instrument_id')
    .notNull()
    .references(() => instruments.id),
  side: text('side').notNull(),
  quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
  orderType: text('order_type').notNull(),
  limitPrice: numeric('limit_price', { precision: 20, scale: 6 }),
  stopLossPrice: numeric('stop_loss_price', { precision: 20, scale: 6 }),
  currency: char('currency', { length: 3 }).notNull(),
  executionMode: text('execution_mode').notNull(),
  brokerId: text('broker_id'),
  exactOrderHash: text('exact_order_hash').notNull(),
  estimatedNotional: numeric('estimated_notional', { precision: 20, scale: 4 }).notNull(),
  estimatedFees: numeric('estimated_fees', { precision: 20, scale: 4 }).notNull(),
  estimatedSlippage: numeric('estimated_slippage', { precision: 20, scale: 4 }).notNull(),
  riskDecisionId: text('risk_decision_id')
    .notNull()
    .references(() => riskDecisions.id),
  expiresAtUtc: timestamp('expires_at_utc', { withTimezone: true }).notNull(),
  status: text('status').notNull(),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
});

export const paperOrders = pgTable('paper_orders', {
  id: text('id').primaryKey(),
  approvalId: text('approval_id')
    .notNull()
    .references(() => orderApprovals.approvalId),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  portfolioId: text('portfolio_id')
    .notNull()
    .references(() => portfolios.id),
  instrumentId: text('instrument_id')
    .notNull()
    .references(() => instruments.id),
  side: text('side').notNull(),
  quantity: numeric('quantity', { precision: 20, scale: 6 }).notNull(),
  filledQuantity: numeric('filled_quantity', { precision: 20, scale: 6 }).notNull(),
  orderType: text('order_type').notNull(),
  fillPrice: numeric('fill_price', { precision: 20, scale: 6 }).notNull(),
  fees: numeric('fees', { precision: 20, scale: 4 }).notNull(),
  slippageCost: numeric('slippage_cost', { precision: 20, scale: 4 }).notNull(),
  currency: char('currency', { length: 3 }).notNull(),
  status: text('status').notNull(),
  riskDecisionId: text('risk_decision_id')
    .notNull()
    .references(() => riskDecisions.id),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
});

export const brokerReconciliationQueue = pgTable('broker_reconciliation_queue', {
  id: text('id').primaryKey(),
  approvalId: text('approval_id')
    .notNull()
    .references(() => orderApprovals.approvalId),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  brokerId: text('broker_id').notNull(),
  brokerOrderRef: text('broker_order_ref'),
  state: text('state').notNull(),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
  updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull(),
});

export const strategies = pgTable('strategies', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  version: integer('version').notNull().default(1),
  strategyType: text('strategy_type').notNull(),
  description: text('description').notNull(),
  paramsJson: jsonb('params_json').notNull(),
  createdBy: text('created_by').notNull(),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
});

export const backtestRuns = pgTable('backtest_runs', {
  id: text('id').primaryKey(),
  strategyId: text('strategy_id'),
  instrumentId: text('instrument_id')
    .notNull()
    .references(() => instruments.id),
  configJson: jsonb('config_json').notNull(),
  resultJson: jsonb('result_json').notNull(),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
});

export const quantModels = pgTable('quant_models', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  family: text('family').notNull(),
  version: text('version').notNull(),
  targetHorizon: text('target_horizon').notNull(),
  validationMethod: text('validation_method').notNull(),
  mae: numeric('mae', { precision: 12, scale: 6 }).notNull(),
  rmse: numeric('rmse', { precision: 12, scale: 6 }).notNull(),
  brierScore: numeric('brier_score', { precision: 12, scale: 6 }).notNull(),
  calibrationError: numeric('calibration_error', { precision: 12, scale: 6 }).notNull(),
  informationCoefficient: numeric('information_coefficient', { precision: 12, scale: 6 }).notNull(),
  outOfSampleSharpe: numeric('out_of_sample_sharpe', { precision: 10, scale: 4 }).notNull(),
  sortinoRatio: numeric('sortino_ratio', { precision: 10, scale: 4 }).notNull(),
  maxDrawdownPct: numeric('max_drawdown_pct', { precision: 10, scale: 4 }).notNull(),
  turnoverAnnualPct: numeric('turnover_annual_pct', { precision: 10, scale: 4 }).notNull(),
  psiDriftScore: numeric('psi_drift_score', { precision: 10, scale: 4 }).notNull(),
  driftStatus: text('drift_status').notNull(),
  promotionStatus: text('promotion_status').notNull(),
  approvedBy: text('approved_by'),
  updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull(),
});

export const agentRuns = pgTable('agent_runs', {
  id: text('id').primaryKey(),
  instrumentId: text('instrument_id')
    .notNull()
    .references(() => instruments.id),
  symbol: text('symbol').notNull(),
  status: text('status').notNull(),
  modelVersion: text('model_version').notNull(),
  promptInjectionStatus: text('prompt_injection_status').notNull(),
  summary: text('summary').notNull(),
  debateJson: jsonb('debate_json').notNull(),
  confidenceJson: jsonb('confidence_json').notNull(),
  riskAssessmentJson: jsonb('risk_assessment_json').notNull(),
  evidenceJson: jsonb('evidence_json').notNull(),
  dataMode: text('data_mode').notNull(),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
});

export const aiTelemetry = pgTable('ai_telemetry', {
  id: text('id').primaryKey(),
  agentId: text('agent_id').notNull(),
  modelVersion: text('model_version').notNull(),
  latencyMs: integer('latency_ms').notNull(),
  promptTokens: integer('prompt_tokens').notNull().default(0),
  completionTokens: integer('completion_tokens').notNull().default(0),
  estimatedCostUsd: numeric('estimated_cost_usd', { precision: 14, scale: 6 }).notNull().default('0'),
  status: text('status').notNull(),
  requestId: text('request_id').notNull(),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
});

export const dataQualityEvents = pgTable('data_quality_events', {
  id: text('id').primaryKey(),
  instrumentId: text('instrument_id').references(() => instruments.id, { onDelete: 'cascade' }),
  providerId: text('provider_id').notNull(),
  issueType: text('issue_type').notNull(),
  severity: text('severity').notNull(),
  detailJson: jsonb('detail_json').notNull(),
  detectedAtUtc: timestamp('detected_at_utc', { withTimezone: true }).notNull(),
});

export const knowledgeGraphEntities = pgTable('knowledge_graph_entities', {
  id: text('id').primaryKey(),
  entityType: text('entity_type').notNull(),
  name: text('name').notNull(),
  symbol: text('symbol'),
  attributesJson: jsonb('attributes_json').notNull().default({}),
  sourceRef: text('source_ref').notNull(),
  confidence: numeric('confidence', { precision: 6, scale: 4 }).notNull(),
  updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull(),
});

export const knowledgeGraphEdges = pgTable('knowledge_graph_edges', {
  id: text('id').primaryKey(),
  sourceEntityId: text('source_entity_id')
    .notNull()
    .references(() => knowledgeGraphEntities.id, { onDelete: 'cascade' }),
  targetEntityId: text('target_entity_id')
    .notNull()
    .references(() => knowledgeGraphEntities.id, { onDelete: 'cascade' }),
  relationshipType: text('relationship_type').notNull(),
  evidenceSummary: text('evidence_summary').notNull(),
  sourceRef: text('source_ref').notNull(),
  confidence: numeric('confidence', { precision: 6, scale: 4 }).notNull(),
  observedAtUtc: timestamp('observed_at_utc', { withTimezone: true }).notNull(),
});

export const financialGoals = pgTable('financial_goals', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  title: text('title').notNull(),
  targetAmount: numeric('target_amount', { precision: 20, scale: 4 }).notNull(),
  currentAmount: numeric('current_amount', { precision: 20, scale: 4 }).notNull(),
  monthlyContribution: numeric('monthly_contribution', { precision: 20, scale: 4 }).notNull(),
  currency: char('currency', { length: 3 }).notNull(),
  targetYear: integer('target_year').notNull(),
  expectedReturnPct: numeric('expected_return_pct', { precision: 8, scale: 4 }).notNull(),
  inflationPct: numeric('inflation_pct', { precision: 8, scale: 4 }).notNull(),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
});

export const sips = pgTable('sips', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  instrumentId: text('instrument_id')
    .notNull()
    .references(() => instruments.id),
  monthlyAmount: numeric('monthly_amount', { precision: 20, scale: 4 }).notNull(),
  currency: char('currency', { length: 3 }).notNull(),
  stepUpPct: numeric('step_up_pct', { precision: 8, scale: 4 }).notNull().default('10'),
  status: text('status').notNull(),
  startDate: date('start_date').notNull(),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
});

export const investmentJournal = pgTable('investment_journal', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  instrumentSymbol: text('instrument_symbol').notNull(),
  thesis: text('thesis').notNull(),
  decisionType: text('decision_type').notNull(),
  emotionTag: text('emotion_tag').notNull(),
  outcomePnl: numeric('outcome_pnl', { precision: 20, scale: 4 }),
  lessonsLearned: text('lessons_learned').notNull(),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
});

export const alerts = pgTable('alerts', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull(),
  instrumentSymbol: text('instrument_symbol').notNull(),
  conditionText: text('condition_text').notNull(),
  severity: text('severity').notNull(),
  status: text('status').notNull().default('ACTIVE'),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
});

export const economicEvents = pgTable('economic_events', {
  id: text('id').primaryKey(),
  eventDateUtc: timestamp('event_date_utc', { withTimezone: true }).notNull(),
  country: text('country').notNull(),
  exchangeCode: text('exchange_code'),
  category: text('category').notNull(),
  title: text('title').notNull(),
  impact: text('impact').notNull(),
  previousValue: text('previous_value'),
  consensusValue: text('consensus_value'),
  source: text('source').notNull(),
  publishedAtUtc: timestamp('published_at_utc', { withTimezone: true }).notNull(),
});

export const brokerConnections = pgTable('broker_connections', {
  id: text('id').primaryKey(),
  brokerName: text('broker_name').notNull(),
  region: text('region').notNull(),
  supportedExchanges: text('supported_exchanges').notNull(),
  adapterVersion: text('adapter_version').notNull(),
  connectionStatus: text('connection_status').notNull(),
  liveExecutionStatus: text('live_execution_status').notNull(),
  blockerReason: text('blocker_reason').notNull(),
  lastCheckedUtc: timestamp('last_checked_utc', { withTimezone: true }).notNull(),
});

export const entitlements = pgTable('entitlements', {
  tierId: text('tier_id').primaryKey(),
  name: text('name').notNull(),
  audience: text('audience').notNull(),
  monthlyPriceUsd: numeric('monthly_price_usd', { precision: 10, scale: 2 }).notNull(),
  aiRunsPerMonth: integer('ai_runs_per_month').notNull(),
  backtestsPerDay: integer('backtests_per_day').notNull(),
  portfoliosLimit: integer('portfolios_limit').notNull(),
  liveFeedsIncluded: boolean('live_feeds_included').notNull(),
  apiAccess: boolean('api_access').notNull(),
});

export const incidents = pgTable('incidents', {
  id: text('id').primaryKey(),
  component: text('component').notNull(),
  severity: text('severity').notNull(),
  status: text('status').notNull(),
  summary: text('summary').notNull(),
  createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
  resolvedAtUtc: timestamp('resolved_at_utc', { withTimezone: true }),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: text('id').primaryKey(),
    eventType: text('event_type').notNull(),
    actorId: text('actor_id').notNull(),
    actorRole: text('actor_role').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id').notNull(),
    payloadJson: jsonb('payload_json').notNull(),
    requestId: text('request_id').notNull(),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull(),
  },
  (table) => [index('idx_pg_audit_logs_created').on(table.createdAtUtc)]
);

export const watchlists = pgTable(
  'watchlists',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    instrumentSymbol: text('instrument_symbol').notNull(),
    notes: text('notes').notNull().default(''),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_pg_watchlists_user_symbol').on(table.userId, table.instrumentSymbol),
    index('idx_pg_watchlists_user').on(table.userId, table.createdAtUtc),
  ]
);

export const userAccountProfiles = pgTable(
  'user_account_profiles',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('ACTIVE'),
    termsVersion: text('terms_version').notNull().default('2026-04-v1'),
    privacyVersion: text('privacy_version').notNull().default('2026-04-v1'),
    consentAcceptedAtUtc: timestamp('consent_accepted_at_utc', { withTimezone: true }),
    inviteCodeUsed: text('invite_code_used'),
    deactivatedAtUtc: timestamp('deactivated_at_utc', { withTimezone: true }),
    deletionRequestedAtUtc: timestamp('deletion_requested_at_utc', { withTimezone: true }),
    updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_pg_user_profiles_status').on(table.status)]
);

export const betaConfig = pgTable('beta_config', {
  id: text('id').primaryKey(),
  registrationMode: text('registration_mode').notNull().default('OPEN'),
  maxBetaUsers: integer('max_beta_users').notNull().default(250),
  activeTermsVersion: text('active_terms_version').notNull().default('2026-04-v1'),
  activePrivacyVersion: text('active_privacy_version').notNull().default('2026-04-v1'),
  updatedBy: text('updated_by').notNull(),
  updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
});

export const betaInvitations = pgTable(
  'beta_invitations',
  {
    code: text('code').primaryKey(),
    email: text('email'),
    assignedRole: text('assigned_role').notNull().default('VIEWER'),
    status: text('status').notNull().default('ACTIVE'),
    invitedBy: text('invited_by').notNull(),
    redeemedByUserId: text('redeemed_by_user_id'),
    expiresAtUtc: timestamp('expires_at_utc', { withTimezone: true }).notNull(),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_pg_beta_invitations_status').on(table.status, table.expiresAtUtc)]
);

export const featureFlags = pgTable('feature_flags', {
  flagKey: text('flag_key').primaryKey(),
  label: text('label').notNull(),
  description: text('description').notNull(),
  enabled: boolean('enabled').notNull().default(true),
  rolloutStage: text('rollout_stage').notNull().default('BETA'),
  updatedBy: text('updated_by').notNull(),
  updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
});

export const userFeedback = pgTable(
  'user_feedback',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    category: text('category').notNull(),
    severity: text('severity').notNull().default('MEDIUM'),
    title: text('title').notNull(),
    description: text('description').notNull(),
    status: text('status').notNull().default('OPEN'),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_pg_user_feedback_user_status').on(table.userId, table.status, table.createdAtUtc)]
);

export const researchReports = pgTable(
  'research_reports',
  {
    id: text('id').primaryKey(),
    instrumentId: text('instrument_id')
      .notNull()
      .references(() => instruments.id, { onDelete: 'cascade' }),
    symbol: text('symbol').notNull(),
    version: integer('version').notNull().default(1),
    title: text('title').notNull(),
    classification: text('classification').notNull(),
    dataMode: text('data_mode').notNull(),
    reportJson: jsonb('report_json').notNull(),
    createdBy: text('created_by').notNull(),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_pg_research_reports_inst_ver').on(table.instrumentId, table.version)]
);

export const betaUserOnboarding = pgTable('beta_user_onboarding', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  preferredMarketsJson: jsonb('preferred_markets_json').notNull().default(['NSE', 'NASDAQ']),
  preferredCurrenciesJson: jsonb('preferred_currencies_json').notNull().default(['INR', 'USD']),
  walkthroughCompleted: boolean('walkthrough_completed').notNull().default(false),
  watchlistInitialized: boolean('watchlist_initialized').notNull().default(false),
  emailVerified: boolean('email_verified').notNull().default(false),
  onboardingCompletedAtUtc: timestamp('onboarding_completed_at_utc', { withTimezone: true }),
  updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
});

export const betaAnalyticsEvents = pgTable(
  'beta_analytics_events',
  {
    id: text('id').primaryKey(),
    userIdHash: text('user_id_hash').notNull(),
    eventType: text('event_type').notNull(),
    featureKey: text('feature_key').notNull(),
    latencyMs: integer('latency_ms').notNull().default(0),
    statusCode: integer('status_code').notNull().default(200),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_pg_beta_analytics_created').on(table.createdAtUtc),
    index('idx_pg_beta_analytics_event_type').on(table.eventType, table.featureKey),
  ]
);

export const providerEntitlements = pgTable('provider_entitlements', {
  providerId: text('provider_id').primaryKey(),
  providerName: text('provider_name').notNull(),
  accountVerified: boolean('account_verified').notNull().default(false),
  contractStatus: text('contract_status').notNull().default('UNCONTRACTED'),
  permittedExchangesJson: jsonb('permitted_exchanges_json').notNull().default([]),
  permittedAssetClassesJson: jsonb('permitted_asset_classes_json').notNull().default([]),
  permittedUseCasesJson: jsonb('permitted_use_cases_json').notNull().default([]),
  displayRightsVerified: boolean('display_rights_verified').notNull().default(false),
  redistributionRightsVerified: boolean('redistribution_rights_verified').notNull().default(false),
  dataRetentionRights: text('data_retention_rights').notNull().default('NONE'),
  rateLimitPerMinute: integer('rate_limit_per_minute').notNull().default(60),
  monthlyCostCapUsd: numeric('monthly_cost_cap_usd', { precision: 12, scale: 2 }).notNull().default('0'),
  validationStatus: text('validation_status').notNull().default('NOT_VALIDATED'),
  lastValidatedUtc: timestamp('last_validated_utc', { withTimezone: true }),
  activated: boolean('activated').notNull().default(false),
  activatedBy: text('activated_by'),
  updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
});

export const aiEvalRuns = pgTable(
  'ai_eval_runs',
  {
    id: text('id').primaryKey(),
    datasetVersion: text('dataset_version').notNull(),
    modelVersion: text('model_version').notNull(),
    totalCases: integer('total_cases').notNull(),
    passRatePct: numeric('pass_rate_pct', { precision: 6, scale: 2 }).notNull(),
    evidenceCoveragePct: numeric('evidence_coverage_pct', { precision: 6, scale: 2 }).notNull(),
    citationAccuracyPct: numeric('citation_accuracy_pct', { precision: 6, scale: 2 }).notNull(),
    numericalAccuracyPct: numeric('numerical_accuracy_pct', { precision: 6, scale: 2 }).notNull(),
    hallucinationRatePct: numeric('hallucination_rate_pct', { precision: 6, scale: 2 }).notNull(),
    uncertaintyHandlingPct: numeric('uncertainty_handling_pct', { precision: 6, scale: 2 }).notNull(),
    avgLatencyMs: integer('avg_latency_ms').notNull(),
    estimatedCostUsd: numeric('estimated_cost_usd', { precision: 12, scale: 6 }).notNull(),
    summaryJson: jsonb('summary_json').notNull(),
    triggeredBy: text('triggered_by').notNull(),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_pg_ai_eval_runs_created').on(table.createdAtUtc)]
);

export const researchFeedback = pgTable(
  'research_feedback',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    reportId: text('report_id'),
    agentRunId: text('agent_run_id'),
    usefulnessRating: integer('usefulness_rating').notNull(),
    citationQualityRating: integer('citation_quality_rating').notNull(),
    clarityRating: integer('clarity_rating').notNull(),
    missingInfoNote: text('missing_info_note').notNull().default(''),
    incorrectStatementNote: text('incorrect_statement_note').notNull().default(''),
    status: text('status').notNull().default('OPEN'),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_pg_research_feedback_user').on(table.userId, table.createdAtUtc)]
);

export const userSubscriptions = pgTable(
  'user_subscriptions',
  {
    userId: text('user_id')
      .primaryKey()
      .references(() => users.id, { onDelete: 'cascade' }),
    tierId: text('tier_id').notNull().default('FREE_RESEARCH'),
    status: text('status').notNull().default('BETA_COMPLIMENTARY'),
    billingMode: text('billing_mode').notNull().default('NO_PAYMENT_COLLECTED_BETA'),
    gracePeriodEndsUtc: timestamp('grace_period_ends_utc', { withTimezone: true }),
    cancelAtPeriodEnd: boolean('cancel_at_period_end').notNull().default(false),
    cancelledAtUtc: timestamp('cancelled_at_utc', { withTimezone: true }),
    updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_pg_user_subscriptions_tier_status').on(table.tierId, table.status)]
);

export const usageMeteringLedger = pgTable(
  'usage_metering_ledger',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull(),
    metricKey: text('metric_key').notNull(),
    units: integer('units').notNull().default(1),
    estimatedCostUsd: numeric('estimated_cost_usd', { precision: 12, scale: 6 }).notNull().default('0'),
    periodYm: text('period_ym').notNull(),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_pg_usage_metering_user_period').on(table.userId, table.periodYm, table.metricKey)]
);

export const securityAssessmentFindings = pgTable(
  'security_assessment_findings',
  {
    id: text('id').primaryKey(),
    domain: text('domain').notNull(),
    title: text('title').notNull(),
    severity: text('severity').notNull(),
    businessImpact: text('business_impact').notNull(),
    sourceType: text('source_type').notNull().default('INTERNAL_PREFLIGHT'),
    remediationOwner: text('remediation_owner').notNull(),
    remediationPlan: text('remediation_plan').notNull(),
    retestStatus: text('retest_status').notNull().default('OPEN'),
    evidenceRef: text('evidence_ref').notNull().default(''),
    createdAtUtc: timestamp('created_at_utc', { withTimezone: true }).notNull().defaultNow(),
    updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_pg_sec_findings_severity_status').on(table.severity, table.retestStatus)]
);

export const betaPilotCohorts = pgTable('beta_pilot_cohorts', {
  cohortCode: text('cohort_code').primaryKey(),
  displayName: text('display_name').notNull(),
  pilotStatus: text('pilot_status').notNull().default('PREPARED'),
  maxUsers: integer('max_users').notNull().default(25),
  autoExpandBlocked: boolean('auto_expand_blocked').notNull().default(true),
  requireStagingValidated: boolean('require_staging_validated').notNull().default(true),
  requireSecurityReadiness: boolean('require_security_readiness').notNull().default(true),
  consentVersion: text('consent_version').notNull().default('v1.15-pilot'),
  termsVersion: text('terms_version').notNull().default('v1.15-pilot'),
  incidentStopActive: boolean('incident_stop_active').notNull().default(false),
  incidentStopReason: text('incident_stop_reason').notNull().default(''),
  suspendedCapabilitiesJson: jsonb('suspended_capabilities_json').notNull().default([]),
  updatedBy: text('updated_by').notNull().default('SYSTEM'),
  updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
});

export const drDrillRuns = pgTable(
  'dr_drill_runs',
  {
    id: text('id').primaryKey(),
    drillType: text('drill_type').notNull(),
    backupFile: text('backup_file').notNull(),
    backupSha256: text('backup_sha256').notNull(),
    integrityVerified: boolean('integrity_verified').notNull().default(false),
    restoredTableCount: integer('restored_table_count').notNull().default(0),
    restoredRowParity: boolean('restored_row_parity').notNull().default(false),
    observedRtoSeconds: doublePrecision('observed_rto_seconds').notNull().default(0),
    targetRtoSeconds: integer('target_rto_seconds').notNull().default(3600),
    observedRpoSeconds: doublePrecision('observed_rpo_seconds').notNull().default(0),
    targetRpoSeconds: integer('target_rpo_seconds').notNull().default(300),
    passed: boolean('passed').notNull().default(false),
    operatorEmail: text('operator_email').notNull(),
    notes: text('notes').notNull().default(''),
    executedAtUtc: timestamp('executed_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_pg_dr_drill_runs_executed').on(table.executedAtUtc)]
);

export const legalComplianceReviews = pgTable(
  'legal_compliance_reviews',
  {
    id: text('id').primaryKey(),
    jurisdiction: text('jurisdiction').notNull(),
    regulatoryDomain: text('regulatory_domain').notNull(),
    requirementSummary: text('requirement_summary').notNull(),
    titanCurrentPosture: text('titan_current_posture').notNull(),
    reviewStatus: text('review_status').notNull().default('PENDING_QUALIFIED_LEGAL_REVIEW'),
    blockingForLiveLaunch: boolean('blocking_for_live_launch').notNull().default(true),
    counselNotes: text('counsel_notes').notNull().default(''),
    updatedAtUtc: timestamp('updated_at_utc', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index('idx_pg_legal_compliance_jurisdiction').on(table.jurisdiction, table.regulatoryDomain)]
);



