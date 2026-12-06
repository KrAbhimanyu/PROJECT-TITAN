export type AssetClass =
  | 'EQUITY'
  | 'FIXED_INCOME'
  | 'FX'
  | 'COMMODITY'
  | 'DERIVATIVE'
  | 'FUND_REAL_ASSET'
  | 'DIGITAL_ASSET';

export type DataMode = 'LIVE_LICENSED' | 'DELAYED_PUBLIC' | 'SIMULATED_RESEARCH';

export type ResearchStatus =
  | 'BUY SETUP'
  | 'SELL/EXIT SETUP'
  | 'WAIT'
  | 'AVOID'
  | 'EXPIRED'
  | 'INSUFFICIENT EVIDENCE';

export type UserRole = 'ADMIN' | 'ANALYST' | 'VIEWER';

export interface ApiEnvelope<T> {
  requestId: string;
  timestampUtc: string;
  dataMode: DataMode;
  provenanceNote: string;
  data: T;
}

export interface ExchangeInfo {
  code: string;
  name: string;
  country: string;
  region: string;
  currency: string;
  timezone: string;
  openTimeLocal: string;
  closeTimeLocal: string;
  tier: 'PRIMARY' | 'EXPANSION';
  coverageStatus: 'ACTIVE_RESEARCH' | 'EXPANSION_READY';
  isOpenNow: boolean;
  nextSessionNote: string;
  holidays: string[];
}

export interface Instrument {
  id: string;
  symbol: string;
  canonicalName: string;
  exchangeCode: string;
  assetClass: AssetClass;
  subClass: string;
  sector: string;
  currency: string;
  country: string;
  isin: string | null;
  lotSize: number;
  tickSize: number;
  lastPrice: number;
  prevClose: number;
  changePct: number;
  dayHigh: number;
  dayLow: number;
  volume20dAvg: number;
  marketCapUsdBn: number | null;
  dataMode: DataMode;
  providerId: string;
  asOfUtc: string;
  freshnessSeconds: number;
  metadata: Record<string, unknown>;
}

export interface OhlcvBar {
  barDate: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  availableAt: string;
  dataMode: DataMode;
}

export interface TechnicalIndicators {
  sma20: number | null;
  sma50: number | null;
  ema12: number | null;
  ema26: number | null;
  rsi14: number | null;
  macd: number | null;
  macdSignal: number | null;
  macdHistogram: number | null;
  bollingerUpper: number | null;
  bollingerMiddle: number | null;
  bollingerLower: number | null;
  atr14: number | null;
  vwap20: number | null;
  volatilityAnnualizedPct: number | null;
  trendRegime: 'UPTREND' | 'DOWNTREND' | 'RANGE_BOUND' | 'HIGH_VOLATILITY';
}

export interface FundamentalSnapshot {
  periodEnd: string;
  availableAt: string;
  revenueBn: number | null;
  netIncomeBn: number | null;
  eps: number | null;
  peRatio: number | null;
  pbRatio: number | null;
  evEbitda: number | null;
  roePct: number | null;
  debtToEquity: number | null;
  dividendYieldPct: number | null;
  freeCashFlowBn: number | null;
  creditRating: string | null;
  expenseRatioPct: number | null;
  aumBn: number | null;
  trackingErrorPct: number | null;
  provenance: string;
}

export interface BondAnalytics {
  faceValue: number;
  couponRatePct: number;
  yearsToMaturity: number;
  frequency: number;
  marketPrice: number;
  ytmPct: number;
  macaulayDuration: number;
  modifiedDuration: number;
  convexity: number;
  dv01: number;
  priceImpactPlus100bpsPct: number;
  priceImpactMinus100bpsPct: number;
}

export interface OptionGreeks {
  optionType: 'CALL' | 'PUT';
  spot: number;
  strike: number;
  timeToExpiryYears: number;
  riskFreeRatePct: number;
  volatilityPct: number;
  theoreticalPrice: number;
  intrinsicValue: number;
  timeValue: number;
  delta: number;
  gamma: number;
  thetaDaily: number;
  vegaPer1Pct: number;
  rhoPer1Pct: number;
}

export interface CorporateAction {
  id: string;
  instrumentId: string;
  actionType: 'DIVIDEND' | 'SPLIT' | 'BONUS' | 'EARNINGS' | 'COUPON' | 'EXPIRY';
  exDate: string;
  description: string;
  value: number | null;
  currency: string;
  source: string;
  publishedAtUtc: string;
}

export interface RiskRules {
  id: string;
  maxTradeRiskPct: number;
  dailyLossLimitPct: number;
  maxDrawdownPct: number;
  maxPositionPct: number;
  maxSectorPct: number;
  maxAssetClassPct: number;
  maxCurrencyExposurePct: number;
  maxAdvParticipationPct: number;
  maxDataAgeSeconds: number;
  killSwitchActive: boolean;
  capitalPreservationMode: boolean;
  allowDerivativesLive: boolean;
  updatedBy: string;
  updatedAtUtc: string;
}

export interface RiskCheckItem {
  code: string;
  label: string;
  passed: boolean;
  severity: 'HARD_VETO' | 'WARNING' | 'INFO';
  measuredValue: string;
  thresholdValue: string;
  detail: string;
}

export interface RiskEvaluationResult {
  decisionId: string;
  approved: boolean;
  status: 'APPROVED' | 'REJECTED';
  recommendedMaxQty: number;
  estimatedOrderValueUsd: number;
  estimatedFeesUsd: number;
  estimatedTradeRiskPct: number;
  checks: RiskCheckItem[];
  stopLossCaveat: string;
  evaluatedAtUtc: string;
}

export interface OrderApproval {
  approvalId: string;
  idempotencyKey: string;
  portfolioId: string;
  instrumentId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  orderType: 'MARKET' | 'LIMIT';
  limitPrice: number | null;
  stopLossPrice: number | null;
  currency: string;
  executionMode: 'PAPER_SIMULATED' | 'LIVE_BROKER';
  brokerId: string | null;
  exactOrderHash: string;
  estimatedNotional: number;
  estimatedFees: number;
  estimatedSlippage: number;
  riskDecision: RiskEvaluationResult;
  expiresAtUtc: string;
  status: 'PENDING_CONFIRMATION' | 'EXECUTED' | 'EXPIRED' | 'REJECTED' | 'BLOCKED_LIVE_BROKER';
  createdAtUtc: string;
}

export interface PaperOrderRecord {
  id: string;
  approvalId: string;
  idempotencyKey: string;
  portfolioId: string;
  instrumentId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  quantity: number;
  filledQuantity: number;
  orderType: string;
  fillPrice: number;
  fees: number;
  slippageCost: number;
  currency: string;
  status: string;
  riskDecisionId: string;
  createdAtUtc: string;
}

export interface PortfolioHolding {
  id: string;
  portfolioId: string;
  instrumentId: string;
  symbol: string;
  canonicalName: string;
  assetClass: AssetClass;
  sector: string;
  currency: string;
  quantity: number;
  avgCost: number;
  lastPrice: number;
  marketValueLocal: number;
  marketValueBaseUsd: number;
  unrealizedPnlBaseUsd: number;
  unrealizedPnlPct: number;
  weightPct: number;
  dataMode: DataMode;
}

export interface DigitalTwinScenarioResult {
  scenarioId: string;
  name: string;
  description: string;
  isHypotheticalScenario: true;
  baselineValueUsd: number;
  stressedValueUsd: number;
  impactUsd: number;
  impactPct: number;
  mostAffectedAssetClass: string;
  liquidityNote: string;
}

export interface SpecialistAgentDef {
  id: string;
  number: number;
  name: string;
  version: string;
  division: string;
  roleSummary: string;
  permissions: string[];
  canModifyRiskRules: false;
  canExecuteOrders: false;
  usesSearchGrounding: boolean;
  isDeterministicNonLLM: boolean;
}

export interface ConfidenceDecomposition {
  predictedProbability: number;
  historicalCalibration: number;
  dataQuality: number;
  evidenceCompleteness: number;
  modelUncertainty: number;
  agentDisagreement: number;
  strategyValidity: number;
  executionRisk: number;
}

export interface AgentDebateEntry {
  agentName: string;
  stance: 'BULLISH' | 'BEARISH' | 'QUANTITATIVE' | 'EVIDENCE' | 'RISK_GUARDIAN';
  thesis: string;
  keyMetrics: string[];
  caveats: string[];
}

export interface AiResearchRun {
  id: string;
  instrumentId: string;
  symbol: string;
  status: ResearchStatus;
  modelVersion: string;
  promptInjectionStatus: 'CLEAN' | 'SANITIZED';
  summary: string;
  debate: AgentDebateEntry[];
  confidence: ConfidenceDecomposition;
  riskGuardianAssessment: {
    approvedForResearch: boolean;
    warnings: string[];
  };
  evidenceCitations: Array<{ title: string; url: string; retrievedAtUtc: string; reliability: 'HIGH' | 'MEDIUM' | 'UNVERIFIED' }>;
  dataMode: DataMode;
  createdAtUtc: string;
  disclaimer: string;
}

export interface BacktestConfig {
  instrumentId: string;
  strategyType: 'SMA_CROSSOVER' | 'RSI_MEAN_REVERSION' | 'BREAKOUT_MOMENTUM';
  fastPeriod: number;
  slowPeriod: number;
  initialCapital: number;
  positionSizePct: number;
  brokerageBps: number;
  exchangeTaxBps: number;
  slippageBps: number;
  spreadBps: number;
  maxAdvParticipationPct: number;
  inSampleSplitPct: number;
}

export interface BacktestResult {
  runId: string;
  instrumentId: string;
  symbol: string;
  currency: string;
  strategyType: string;
  dataMode: DataMode;
  disclaimer: string;
  totalReturnPct: number;
  inSampleReturnPct: number;
  outOfSampleReturnPct: number;
  cagrPct: number;
  sharpeRatio: number;
  sortinoRatio: number;
  maxDrawdownPct: number;
  winRatePct: number;
  totalTrades: number;
  totalCostsPaid: number;
  partialFillsCount: number;
  equityCurve: Array<{ date: string; equity: number; benchmark: number; drawdownPct: number; segment: 'IN_SAMPLE' | 'OUT_OF_SAMPLE' }>;
  trades: Array<{
    entryDate: string;
    exitDate: string;
    entryPrice: number;
    exitPrice: number;
    quantity: number;
    grossPnl: number;
    costs: number;
    netPnl: number;
    partialFill: boolean;
  }>;
}

export interface QuantModelRecord {
  id: string;
  name: string;
  family: string;
  version: string;
  targetHorizon: string;
  validationMethod: string;
  mae: number;
  rmse: number;
  brierScore: number;
  calibrationError: number;
  informationCoefficient: number;
  outOfSampleSharpe: number;
  sortinoRatio: number;
  maxDrawdownPct: number;
  turnoverAnnualPct: number;
  psiDriftScore: number;
  driftStatus: 'NOMINAL' | 'WATCH' | 'DRIFT_ALERT';
  promotionStatus: 'RESEARCH' | 'CANDIDATE' | 'PRODUCTION_APPROVED' | 'RETIRED';
  approvedBy: string | null;
  updatedAtUtc: string;
}
