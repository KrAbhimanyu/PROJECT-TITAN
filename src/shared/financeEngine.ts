import Decimal from 'decimal.js';
import type {
  BacktestConfig,
  BacktestResult,
  BondAnalytics,
  DigitalTwinScenarioResult,
  OhlcvBar,
  OptionGreeks,
  PortfolioHolding,
  TechnicalIndicators,
} from './types.ts';

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

function assertFiniteNumber(val: number, label: string): void {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new Error(`Invalid numeric input for ${label}: must be a finite number.`);
  }
}

/**
 * Decimal-safe monetary rounding and minor-unit conversions (immune to IEEE-754 binary drift).
 */
export function roundMoney(value: number, decimals = 2): number {
  assertFiniteNumber(value, 'roundMoney');
  return new Decimal(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
}

export function roundRate(value: number, decimals = 4): number {
  assertFiniteNumber(value, 'roundRate');
  return new Decimal(value).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).toNumber();
}

export function toMinorUnits(amount: number, minorFactor = 100): number {
  assertFiniteNumber(amount, 'toMinorUnits');
  return new Decimal(amount).times(minorFactor).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
}

export function fromMinorUnits(minor: number, minorFactor = 100): number {
  assertFiniteNumber(minor, 'fromMinorUnits');
  return new Decimal(minor).div(minorFactor).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber();
}

/**
 * Reference FX conversion table (USD base). Explicitly stamped with reference provenance.
 */
export const REFERENCE_FX_TO_USD: Record<string, number> = {
  USD: 1.0,
  INR: 0.01185, // ~84.39 INR/USD reference
  EUR: 1.078,
  GBP: 1.268,
  JPY: 0.00658,
  SGD: 0.746,
  AED: 0.2723,
  AUD: 0.652,
  HKD: 0.1286,
};

export function convertCurrency(amount: number, fromCurrency: string, toCurrency: string): number {
  assertFiniteNumber(amount, 'amount');
  const fromKey = fromCurrency.trim().toUpperCase();
  const toKey = toCurrency.trim().toUpperCase();
  const fromRate = REFERENCE_FX_TO_USD[fromKey];
  const toRate = REFERENCE_FX_TO_USD[toKey];
  if (!fromRate || !toRate) {
    throw new Error(`Unsupported currency conversion: ${fromCurrency} -> ${toCurrency}`);
  }
  if (fromKey === toKey) return roundMoney(amount, 4);
  return new Decimal(amount)
    .times(fromRate)
    .div(toRate)
    .toDecimalPlaces(4, Decimal.ROUND_HALF_UP)
    .toNumber();
}

/**
 * Deterministic calendar, leap-year, holiday, and timezone utilities.
 */
export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function convertUtcToExchangeLocalDate(utcIso: string, timezone: string): string {
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid UTC timestamp: ${utcIso}`);
  }
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return formatter.format(date);
}

export function isExchangeTradingDay(localDateIso: string, holidays: string[]): boolean {
  const d = new Date(`${localDateIso}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date: ${localDateIso}`);
  const dow = d.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !holidays.includes(localDateIso);
}

/**
 * Deterministic brokerage, exchange fee, and transaction tax computation (decimal-safe).
 */
export function computeTransactionCosts(params: {
  notional: number;
  brokerageBps: number;
  exchangeTaxBps: number;
  slippageBps?: number;
  spreadBps?: number;
}): {
  brokerage: number;
  exchangeTax: number;
  slippageCost: number;
  spreadCost: number;
  totalDirectFees: number;
  totalAllInCost: number;
} {
  assertFiniteNumber(params.notional, 'notional');
  if (params.notional < 0) throw new Error('Notional cannot be negative.');
  const n = new Decimal(params.notional);
  const brokerage = n.times(params.brokerageBps).div(10000).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  const exchangeTax = n.times(params.exchangeTaxBps).div(10000).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  const slippageCost = n.times(params.slippageBps ?? 0).div(10000).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  const spreadCost = n.times((params.spreadBps ?? 0) / 2).div(10000).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  const totalDirectFees = brokerage.plus(exchangeTax);
  const totalAllInCost = totalDirectFees.plus(slippageCost).plus(spreadCost);

  return {
    brokerage: brokerage.toDecimalPlaces(2).toNumber(),
    exchangeTax: exchangeTax.toDecimalPlaces(2).toNumber(),
    slippageCost: slippageCost.toDecimalPlaces(2).toNumber(),
    spreadCost: spreadCost.toDecimalPlaces(2).toNumber(),
    totalDirectFees: totalDirectFees.toDecimalPlaces(2).toNumber(),
    totalAllInCost: totalAllInCost.toDecimalPlaces(2).toNumber(),
  };
}

/**
 * Deterministic Position Sizing respecting max risk %, stop distance, fees, cash, ADV liquidity, and exchange lot size.
 */
export function computeSafePositionSize(params: {
  portfolioEquity: number;
  availableCash: number;
  maxTradeRiskPct: number;
  maxPositionPct: number;
  entryPrice: number;
  stopLossPrice: number;
  feeRateBps: number;
  volume20dAvg: number;
  maxAdvParticipationPct: number;
  lotSize?: number;
}): {
  recommendedQty: number;
  limitingFactor: 'RISK_BUDGET' | 'POSITION_CAP' | 'CASH' | 'LIQUIDITY_ADV' | 'ZERO_STOP_DISTANCE';
  estimatedRiskAmount: number;
  estimatedNotional: number;
} {
  const lotSize = Math.max(1, Math.floor(params.lotSize ?? 1));
  if (params.entryPrice <= 0 || params.portfolioEquity <= 0 || params.availableCash <= 0) {
    return { recommendedQty: 0, limitingFactor: 'CASH', estimatedRiskAmount: 0, estimatedNotional: 0 };
  }
  const stopDist = new Decimal(params.entryPrice).minus(params.stopLossPrice).abs();
  if (stopDist.lte(0)) {
    return { recommendedQty: 0, limitingFactor: 'ZERO_STOP_DISTANCE', estimatedRiskAmount: 0, estimatedNotional: 0 };
  }

  const feePerUnit = new Decimal(params.entryPrice).times(params.feeRateBps).div(10000);
  const riskPerUnit = stopDist.plus(feePerUnit);
  const riskBudget = new Decimal(params.portfolioEquity).times(params.maxTradeRiskPct).div(100);
  const posBudget = new Decimal(params.portfolioEquity).times(params.maxPositionPct).div(100);
  const unitCashNeed = new Decimal(params.entryPrice).plus(feePerUnit);

  const qtyByRisk = riskBudget.div(riskPerUnit).floor().toNumber();
  const qtyByPos = posBudget.div(params.entryPrice).floor().toNumber();
  const qtyByCash = new Decimal(params.availableCash).div(unitCashNeed).floor().toNumber();
  const qtyByAdv = new Decimal(params.volume20dAvg).times(params.maxAdvParticipationPct).div(100).floor().toNumber();

  const candidates: Array<{ qty: number; reason: 'RISK_BUDGET' | 'POSITION_CAP' | 'CASH' | 'LIQUIDITY_ADV' }> = [
    { qty: qtyByRisk, reason: 'RISK_BUDGET' },
    { qty: qtyByPos, reason: 'POSITION_CAP' },
    { qty: qtyByCash, reason: 'CASH' },
    { qty: qtyByAdv, reason: 'LIQUIDITY_ADV' },
  ];
  candidates.sort((a, b) => a.qty - b.qty);
  const rawMin = Math.max(0, candidates[0].qty);
  const lotAdjusted = Math.floor(rawMin / lotSize) * lotSize;

  return {
    recommendedQty: lotAdjusted,
    limitingFactor: candidates[0].reason,
    estimatedRiskAmount: new Decimal(lotAdjusted).times(riskPerUnit).toDecimalPlaces(2).toNumber(),
    estimatedNotional: new Decimal(lotAdjusted).times(params.entryPrice).toDecimalPlaces(2).toNumber(),
  };
}

/**
 * Corporate Action adjustment engine (Stock splits & bonus issues retroactively adjust pre-exDate OHLCV without distorting volume value).
 */
export function adjustBarsForCorporateActions(
  bars: OhlcvBar[],
  actions: Array<{ actionType: 'SPLIT' | 'BONUS' | 'DIVIDEND'; exDate: string; factor: number }>
): OhlcvBar[] {
  const sorted = [...bars].sort((a, b) => a.barDate.localeCompare(b.barDate));
  return sorted.map((bar) => {
    let priceMultiplier = new Decimal(1);
    let volumeMultiplier = new Decimal(1);

    for (const act of actions) {
      if (bar.barDate < act.exDate && act.factor > 0) {
        if (act.actionType === 'SPLIT' || act.actionType === 'BONUS') {
          priceMultiplier = priceMultiplier.div(act.factor);
          volumeMultiplier = volumeMultiplier.times(act.factor);
        } else if (act.actionType === 'DIVIDEND') {
          // Proportional dividend adjustment factor: (close - div) / close bounded > 0
          const adj = new Decimal(Math.max(0.01, bar.close - act.factor)).div(Math.max(0.01, bar.close));
          priceMultiplier = priceMultiplier.times(adj);
        }
      }
    }

    return {
      ...bar,
      open: new Decimal(bar.open).times(priceMultiplier).toDecimalPlaces(4).toNumber(),
      high: new Decimal(bar.high).times(priceMultiplier).toDecimalPlaces(4).toNumber(),
      low: new Decimal(bar.low).times(priceMultiplier).toDecimalPlaces(4).toNumber(),
      close: new Decimal(bar.close).times(priceMultiplier).toDecimalPlaces(4).toNumber(),
      volume: new Decimal(bar.volume).times(volumeMultiplier).toDecimalPlaces(0).toNumber(),
    };
  });
}

/**
 * Technical indicators computed deterministically from chronologically sorted OHLCV bars.
 */
export function computeSMA(values: number[], period: number): number | null {
  if (values.length < period || period <= 0) return null;
  const slice = values.slice(values.length - period);
  const sum = slice.reduce((acc, v) => acc.plus(v), new Decimal(0));
  return sum.div(period).toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber();
}

export function computeEMA(values: number[], period: number): number | null {
  if (values.length < period || period <= 0) return null;
  const k = new Decimal(2).div(period + 1);
  const oneMinusK = new Decimal(1).minus(k);
  let ema = values.slice(0, period).reduce((a, b) => a.plus(b), new Decimal(0)).div(period);
  for (let i = period; i < values.length; i++) {
    ema = new Decimal(values[i]).times(k).plus(ema.times(oneMinusK));
  }
  return ema.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber();
}

export function computeRSI(closes: number[], period = 14): number | null {
  if (closes.length < period + 1 || period <= 0) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses -= diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgGain === 0 && avgLoss === 0) return 50;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return roundMoney(100 - 100 / (1 + rs), 2);
}

export function computeATR(bars: OhlcvBar[], period = 14): number | null {
  if (bars.length < period + 1 || period <= 0) return null;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const highLow = bars[i].high - bars[i].low;
    const highPrevClose = Math.abs(bars[i].high - bars[i - 1].close);
    const lowPrevClose = Math.abs(bars[i].low - bars[i - 1].close);
    trs.push(Math.max(highLow, highPrevClose, lowPrevClose));
  }
  const recent = trs.slice(-period);
  return roundRate(recent.reduce((a, b) => a + b, 0) / period, 4);
}

export function computeTechnicalIndicators(bars: OhlcvBar[]): TechnicalIndicators {
  const closes = bars.map((b) => b.close);
  const sma20 = computeSMA(closes, 20);
  const sma50 = computeSMA(closes, 50);
  const ema12 = computeEMA(closes, 12);
  const ema26 = computeEMA(closes, 26);
  const rsi14 = computeRSI(closes, 14);
  const atr14 = computeATR(bars, 14);

  let macd: number | null = null;
  let macdSignal: number | null = null;
  let macdHistogram: number | null = null;
  if (closes.length >= 35) {
    const macdSeries: number[] = [];
    for (let i = 26; i <= closes.length; i++) {
      const sub = closes.slice(0, i);
      const e12 = computeEMA(sub, 12);
      const e26 = computeEMA(sub, 26);
      if (e12 !== null && e26 !== null) {
        macdSeries.push(e12 - e26);
      }
    }
    if (macdSeries.length >= 9) {
      macd = roundRate(macdSeries[macdSeries.length - 1], 4);
      macdSignal = computeEMA(macdSeries, 9);
      macdHistogram = macdSignal !== null ? roundRate(macd - macdSignal, 4) : null;
    }
  }

  let bollingerUpper: number | null = null;
  const bollingerMiddle: number | null = sma20;
  let bollingerLower: number | null = null;
  if (closes.length >= 20 && sma20 !== null) {
    const window = closes.slice(-20);
    const variance = window.reduce((acc, v) => acc + (v - sma20) ** 2, 0) / 20;
    const stdDev = Math.sqrt(variance);
    bollingerUpper = roundRate(sma20 + 2 * stdDev, 4);
    bollingerLower = roundRate(sma20 - 2 * stdDev, 4);
  }

  let vwap20: number | null = null;
  if (bars.length >= 20) {
    const slice = bars.slice(-20);
    let pvSum = 0;
    let volSum = 0;
    for (const b of slice) {
      const typical = (b.high + b.low + b.close) / 3;
      pvSum += typical * b.volume;
      volSum += b.volume;
    }
    vwap20 = volSum > 0 ? roundRate(pvSum / volSum, 4) : null;
  }

  let volatilityAnnualizedPct: number | null = null;
  if (closes.length >= 21) {
    const rets: number[] = [];
    for (let i = closes.length - 20; i < closes.length; i++) {
      if (closes[i - 1] > 0 && closes[i] > 0) {
        rets.push(Math.log(closes[i] / closes[i - 1]));
      }
    }
    if (rets.length > 1) {
      const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
      const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1);
      volatilityAnnualizedPct = roundMoney(Math.sqrt(variance * 252) * 100, 2);
    }
  }

  const lastClose = closes[closes.length - 1] ?? 0;
  let trendRegime: TechnicalIndicators['trendRegime'] = 'RANGE_BOUND';
  if ((volatilityAnnualizedPct ?? 0) > 40) {
    trendRegime = 'HIGH_VOLATILITY';
  } else if (sma20 !== null && sma50 !== null) {
    if (lastClose > sma20 && sma20 > sma50) trendRegime = 'UPTREND';
    else if (lastClose < sma20 && sma20 < sma50) trendRegime = 'DOWNTREND';
  }

  return {
    sma20,
    sma50,
    ema12,
    ema26,
    rsi14,
    macd,
    macdSignal,
    macdHistogram,
    bollingerUpper,
    bollingerMiddle,
    bollingerLower,
    atr14,
    vwap20,
    volatilityAnnualizedPct,
    trendRegime,
  };
}

/**
 * Fixed Income / Bond deterministic mathematics: Price, YTM (Newton-Raphson), Macaulay & Modified Duration, Convexity, DV01.
 */
export function computeBondPrice(
  faceValue: number,
  couponRatePct: number,
  ytmPct: number,
  yearsToMaturity: number,
  frequency = 2
): number {
  assertFiniteNumber(faceValue, 'faceValue');
  assertFiniteNumber(couponRatePct, 'couponRatePct');
  assertFiniteNumber(ytmPct, 'ytmPct');
  assertFiniteNumber(yearsToMaturity, 'yearsToMaturity');
  if (faceValue <= 0 || yearsToMaturity <= 0 || frequency <= 0) {
    throw new Error('Bond faceValue, yearsToMaturity, and frequency must be positive.');
  }
  const periods = Math.max(1, Math.round(yearsToMaturity * frequency));
  const coupon = new Decimal(faceValue).times(couponRatePct).div(100).div(frequency);
  const r = new Decimal(ytmPct).div(100).div(frequency);
  if (r.lte(-1)) throw new Error('Invalid negative YTM <= -100% per period.');

  let pv = new Decimal(0);
  for (let t = 1; t <= periods; t++) {
    pv = pv.plus(coupon.div(new Decimal(1).plus(r).pow(t)));
  }
  pv = pv.plus(new Decimal(faceValue).div(new Decimal(1).plus(r).pow(periods)));
  return pv.toDecimalPlaces(4, Decimal.ROUND_HALF_UP).toNumber();
}

export function computeBondAnalytics(params: {
  faceValue: number;
  couponRatePct: number;
  yearsToMaturity: number;
  marketPrice: number;
  frequency?: number;
}): BondAnalytics {
  const frequency = params.frequency ?? 2;
  const { faceValue, couponRatePct, yearsToMaturity, marketPrice } = params;
  if (faceValue <= 0 || yearsToMaturity <= 0 || marketPrice <= 0 || frequency <= 0 || couponRatePct < 0) {
    throw new Error('Bond inputs must have positive faceValue, yearsToMaturity, marketPrice, frequency and non-negative coupon.');
  }
  const periods = Math.max(1, Math.round(yearsToMaturity * frequency));
  const coupon = (faceValue * (couponRatePct / 100)) / frequency;

  // Solve YTM via Newton-Raphson with support for zero-coupon & negative yields (> -10%)
  let ytm = Math.max(0.005, couponRatePct / 100 || 0.04);
  for (let iter = 0; iter < 150; iter++) {
    const r = ytm / frequency;
    let f = -marketPrice;
    let df = 0;
    for (let t = 1; t <= periods; t++) {
      const cf = t === periods ? coupon + faceValue : coupon;
      const denom = (1 + r) ** t;
      f += cf / denom;
      df -= (t * cf) / (frequency * (1 + r) ** (t + 1));
    }
    if (Math.abs(f) < 1e-9 || Math.abs(df) < 1e-12) break;
    ytm = Math.max(-0.1, Math.min(2.0, ytm - f / df));
  }

  const r = ytm / frequency;
  let weightedTimePv = 0;
  let convexitySum = 0;
  let computedPrice = 0;
  for (let t = 1; t <= periods; t++) {
    const cf = t === periods ? coupon + faceValue : coupon;
    const pv = cf / (1 + r) ** t;
    computedPrice += pv;
    weightedTimePv += (t / frequency) * pv;
    convexitySum += (cf * t * (t + 1)) / ((1 + r) ** (t + 2) * frequency ** 2);
  }

  const macaulayDuration = computedPrice > 0 ? weightedTimePv / computedPrice : 0;
  const modifiedDuration = macaulayDuration / (1 + r);
  const convexity = computedPrice > 0 ? convexitySum / computedPrice : 0;
  const dv01 = (modifiedDuration * computedPrice) / 10000;

  const dyUp = 0.01;
  const dyDown = -0.01;
  const priceImpactPlus100bpsPct = (-modifiedDuration * dyUp + 0.5 * convexity * dyUp ** 2) * 100;
  const priceImpactMinus100bpsPct = (-modifiedDuration * dyDown + 0.5 * convexity * dyDown ** 2) * 100;

  return {
    faceValue,
    couponRatePct,
    yearsToMaturity,
    frequency,
    marketPrice,
    ytmPct: roundMoney(ytm * 100, 3),
    macaulayDuration: roundMoney(macaulayDuration, 3),
    modifiedDuration: roundMoney(modifiedDuration, 3),
    convexity: roundMoney(convexity, 2),
    dv01: roundMoney(dv01, 4),
    priceImpactPlus100bpsPct: roundMoney(priceImpactPlus100bpsPct, 2),
    priceImpactMinus100bpsPct: roundMoney(priceImpactMinus100bpsPct, 2),
  };
}

function normalPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

function normalCdf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const absX = Math.abs(x) / Math.sqrt(2);
  const t = 1 / (1 + 0.3275911 * absX);
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const erf = 1 - ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t * Math.exp(-absX * absX);
  return 0.5 * (1 + sign * erf);
}

/**
 * Derivatives: Black-Scholes-Merton European option valuation and analytical Greeks.
 */
export function computeBlackScholes(params: {
  optionType: 'CALL' | 'PUT';
  spot: number;
  strike: number;
  timeToExpiryYears: number;
  riskFreeRatePct: number;
  volatilityPct: number;
}): OptionGreeks {
  const { optionType, spot, strike, timeToExpiryYears, riskFreeRatePct, volatilityPct } = params;
  if (spot <= 0 || strike <= 0 || timeToExpiryYears < 0 || volatilityPct < 0) {
    throw new Error('Option spot and strike must be positive; timeToExpiryYears and volatilityPct must be non-negative.');
  }

  const intrinsicValue =
    optionType === 'CALL' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);

  // Exact expiry boundary (T = 0)
  if (timeToExpiryYears === 0 || volatilityPct === 0) {
    const disc = Math.exp(-(riskFreeRatePct / 100) * timeToExpiryYears);
    const theoreticalPrice =
      optionType === 'CALL'
        ? Math.max(0, spot - strike * disc)
        : Math.max(0, strike * disc - spot);
    return {
      optionType,
      spot,
      strike,
      timeToExpiryYears,
      riskFreeRatePct,
      volatilityPct,
      theoreticalPrice: roundMoney(theoreticalPrice, 4),
      intrinsicValue: roundMoney(intrinsicValue, 4),
      timeValue: roundMoney(Math.max(0, theoreticalPrice - intrinsicValue), 4),
      delta: optionType === 'CALL' ? (spot > strike ? 1 : 0) : spot < strike ? -1 : 0,
      gamma: 0,
      thetaDaily: 0,
      vegaPer1Pct: 0,
      rhoPer1Pct: 0,
    };
  }

  const T = timeToExpiryYears;
  const r = riskFreeRatePct / 100;
  const sigma = Math.min(5.0, Math.max(1e-4, volatilityPct / 100)); // Support extreme vol up to 500%
  const sqrtT = Math.sqrt(T);

  const d1 = (Math.log(spot / strike) + (r + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;
  const disc = Math.exp(-r * T);

  const callPrice = spot * normalCdf(d1) - strike * disc * normalCdf(d2);
  const putPrice = strike * disc * normalCdf(-d2) - spot * normalCdf(-d1);
  const theoreticalPrice = optionType === 'CALL' ? callPrice : putPrice;
  const timeValue = Math.max(0, theoreticalPrice - intrinsicValue);

  const delta = optionType === 'CALL' ? normalCdf(d1) : normalCdf(d1) - 1;
  const gamma = normalPdf(d1) / (spot * sigma * sqrtT);
  const vegaPer1Pct = (spot * normalPdf(d1) * sqrtT) / 100;

  const thetaAnnual =
    optionType === 'CALL'
      ? -(spot * normalPdf(d1) * sigma) / (2 * sqrtT) - r * strike * disc * normalCdf(d2)
      : -(spot * normalPdf(d1) * sigma) / (2 * sqrtT) + r * strike * disc * normalCdf(-d2);
  const thetaDaily = thetaAnnual / 365;

  const rhoPer1Pct =
    optionType === 'CALL'
      ? (strike * T * disc * normalCdf(d2)) / 100
      : (-strike * T * disc * normalCdf(-d2)) / 100;

  return {
    optionType,
    spot,
    strike,
    timeToExpiryYears: roundRate(T, 4),
    riskFreeRatePct,
    volatilityPct,
    theoreticalPrice: roundMoney(theoreticalPrice, 4),
    intrinsicValue: roundMoney(intrinsicValue, 4),
    timeValue: roundMoney(timeValue, 4),
    delta: roundRate(delta, 4),
    gamma: roundRate(gamma, 5),
    thetaDaily: roundMoney(thetaDaily, 4),
    vegaPer1Pct: roundMoney(vegaPer1Pct, 4),
    rhoPer1Pct: roundMoney(rhoPer1Pct, 4),
  };
}

/**
 * Funds & SIP deterministic inflation-adjusted projection with annual step-up (decimal-safe).
 */
export function computeSIPProjection(params: {
  monthlyContribution: number;
  expectedAnnualReturnPct: number;
  annualInflationPct: number;
  years: number;
  annualStepUpPct?: number;
}) {
  if (params.monthlyContribution < 0 || params.years <= 0) {
    throw new Error('SIP monthlyContribution must be non-negative and years must be positive.');
  }
  const { monthlyContribution, expectedAnnualReturnPct, annualInflationPct, years } = params;
  const stepUp = new Decimal(params.annualStepUpPct ?? 0).div(100);
  const monthlyRate = new Decimal(expectedAnnualReturnPct).div(100).div(12);
  const monthlyInflation = new Decimal(annualInflationPct).div(100).div(12);

  let nominalCorpus = new Decimal(0);
  let totalInvested = new Decimal(0);
  let currentMonthly = new Decimal(monthlyContribution);
  const yearlySchedule: Array<{
    year: number;
    invested: number;
    nominalValue: number;
    inflationAdjustedValue: number;
  }> = [];

  for (let y = 1; y <= years; y++) {
    for (let m = 1; m <= 12; m++) {
      nominalCorpus = nominalCorpus.plus(currentMonthly).times(new Decimal(1).plus(monthlyRate));
      totalInvested = totalInvested.plus(currentMonthly);
    }
    const inflationFactor = new Decimal(1).plus(monthlyInflation).pow(y * 12);
    yearlySchedule.push({
      year: y,
      invested: totalInvested.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      nominalValue: nominalCorpus.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
      inflationAdjustedValue: nominalCorpus.div(inflationFactor).toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toNumber(),
    });
    currentMonthly = currentMonthly.times(new Decimal(1).plus(stepUp));
  }

  const finalPoint = yearlySchedule[yearlySchedule.length - 1] ?? {
    invested: 0,
    nominalValue: 0,
    inflationAdjustedValue: 0,
  };

  return {
    totalInvested: finalPoint.invested,
    nominalCorpus: finalPoint.nominalValue,
    realPurchasingPowerCorpus: finalPoint.inflationAdjustedValue,
    estimatedNominalGain: new Decimal(finalPoint.nominalValue).minus(finalPoint.invested).toDecimalPlaces(2).toNumber(),
    yearlySchedule,
    note: 'Deterministic mathematical projection based on assumed constant returns and inflation — not a guarantee of future returns.',
  };
}

/**
 * Deterministic Portfolio Analytics & Digital Twin Hypothetical Scenarios.
 */
export function computePortfolioSummary(holdings: PortfolioHolding[], cashUsd: number) {
  const investedDec = holdings.reduce((s, h) => s.plus(h.marketValueBaseUsd), new Decimal(0));
  const totalEquityDec = investedDec.plus(cashUsd);
  const totalEquityUsd = totalEquityDec.toDecimalPlaces(2).toNumber();
  const totalUnrealizedPnlUsd = holdings
    .reduce((s, h) => s.plus(h.unrealizedPnlBaseUsd), new Decimal(0))
    .toDecimalPlaces(2)
    .toNumber();

  const hhi = roundMoney(
    holdings.reduce((acc, h) => {
      const w = totalEquityUsd > 0 ? (h.marketValueBaseUsd / totalEquityUsd) * 100 : 0;
      return acc + w * w;
    }, 0),
    1
  );

  const byAssetClass: Record<string, number> = {};
  const bySector: Record<string, number> = {};
  const byCurrency: Record<string, number> = {};

  for (const h of holdings) {
    byAssetClass[h.assetClass] = roundMoney((byAssetClass[h.assetClass] ?? 0) + h.marketValueBaseUsd, 2);
    bySector[h.sector] = roundMoney((bySector[h.sector] ?? 0) + h.marketValueBaseUsd, 2);
    byCurrency[h.currency] = roundMoney((byCurrency[h.currency] ?? 0) + h.marketValueBaseUsd, 2);
  }
  byCurrency['USD'] = roundMoney((byCurrency['USD'] ?? 0) + cashUsd, 2);

  return {
    totalEquityUsd,
    investedUsd: investedDec.toDecimalPlaces(2).toNumber(),
    cashUsd: roundMoney(cashUsd, 2),
    cashAllocationPct: totalEquityUsd > 0 ? roundMoney((cashUsd / totalEquityUsd) * 100, 2) : 100,
    totalUnrealizedPnlUsd,
    concentrationHhi: hhi,
    concentrationRating: hhi > 2500 ? 'HIGH' : hhi > 1500 ? 'MODERATE' : 'DIVERSIFIED',
    byAssetClass,
    bySector,
    byCurrency,
  };
}

export function runPortfolioDigitalTwin(
  holdings: PortfolioHolding[],
  cashUsd: number
): DigitalTwinScenarioResult[] {
  const baselineValueUsd = roundMoney(
    holdings.reduce((s, h) => s + h.marketValueBaseUsd, 0) + cashUsd,
    2
  );

  const scenarios: Array<{
    id: string;
    name: string;
    description: string;
    shocks: Record<string, number>;
    fxInrShock?: number;
    liquidityNote: string;
  }> = [
    {
      id: 'eq_crash_10',
      name: 'Global Equity Correction (-10%)',
      description: 'Broad equity drawdown of 10%, mild flight-to-quality lift in sovereign bonds (+1.5%) and gold (+3%).',
      shocks: { EQUITY: -0.1, FUND_REAL_ASSET: -0.075, FIXED_INCOME: 0.015, COMMODITY: 0.03, DIGITAL_ASSET: -0.18, DERIVATIVE: -0.25, FX: 0 },
      liquidityNote: 'Normal exchange liquidity; moderate widening in small-cap bid-ask spreads.',
    },
    {
      id: 'eq_bear_20',
      name: 'Bear Market Stress (-20%)',
      description: 'Severe global equity drawdown (-20%), credit widening, crypto drawdown (-35%), sovereign duration bid (+3%).',
      shocks: { EQUITY: -0.2, FUND_REAL_ASSET: -0.16, FIXED_INCOME: 0.03, COMMODITY: -0.04, DIGITAL_ASSET: -0.35, DERIVATIVE: -0.45, FX: 0 },
      liquidityNote: 'Elevated correlation across risk assets; wider spreads on ETFs and mid-caps.',
    },
    {
      id: 'eq_crisis_30',
      name: 'Systemic Crisis Shock (-30%)',
      description: 'Tail-risk 30% equity decline with cross-asset correlation convergence and liquidity stress.',
      shocks: { EQUITY: -0.3, FUND_REAL_ASSET: -0.25, FIXED_INCOME: -0.02, COMMODITY: -0.1, DIGITAL_ASSET: -0.5, DERIVATIVE: -0.65, FX: 0 },
      liquidityNote: 'Severe liquidity stress; stop-loss execution gaps likely across equities and derivatives.',
    },
    {
      id: 'rate_hike_200bps',
      name: 'Central Bank Rate Shock (+200 bps)',
      description: 'Sharp 200 bps parallel yield curve rise compressing long-duration bonds (-12%) and high-multiple equities (-9%).',
      shocks: { EQUITY: -0.09, FUND_REAL_ASSET: -0.1, FIXED_INCOME: -0.12, COMMODITY: -0.03, DIGITAL_ASSET: -0.15, DERIVATIVE: -0.18, FX: 0.02 },
      liquidityNote: 'Fixed-income secondary market spreads widen sharply; cash earns higher short-term yield.',
    },
    {
      id: 'inr_depreciation_10',
      name: 'INR Depreciation Shock (-10% vs USD)',
      description: 'Indian Rupee weakens 10% against USD; INR-denominated holdings decline in USD terms while USD assets hold value.',
      shocks: { EQUITY: 0, FUND_REAL_ASSET: 0, FIXED_INCOME: 0, COMMODITY: 0.02, DIGITAL_ASSET: 0, DERIVATIVE: 0, FX: -0.1 },
      fxInrShock: -0.1,
      liquidityNote: 'Export-oriented Indian IT/Pharma may partially offset FX drag; currency hedge effectiveness varies.',
    },
    {
      id: 'inflation_commodity_spike',
      name: 'Stagflation & Commodity Spike (+25% Energy/Gold)',
      description: 'Persistent inflation shock lifts commodities (+25%) while pressuring equities (-12%) and nominal bonds (-8%).',
      shocks: { EQUITY: -0.12, FUND_REAL_ASSET: -0.06, FIXED_INCOME: -0.08, COMMODITY: 0.25, DIGITAL_ASSET: -0.1, DERIVATIVE: -0.15, FX: 0 },
      liquidityNote: 'Real assets and short-duration inflation-linked instruments provide partial ballast.',
    },
  ];

  return scenarios.map((sc) => {
    let stressedHoldings = 0;
    const impactByClass: Record<string, number> = {};

    for (const h of holdings) {
      let shock = sc.shocks[h.assetClass] ?? 0;
      if (sc.fxInrShock && h.currency === 'INR') {
        shock += sc.fxInrShock;
      }
      const nextVal = Math.max(0, h.marketValueBaseUsd * (1 + shock));
      const delta = nextVal - h.marketValueBaseUsd;
      stressedHoldings += nextVal;
      impactByClass[h.assetClass] = (impactByClass[h.assetClass] ?? 0) + delta;
    }

    const stressedValueUsd = roundMoney(stressedHoldings + cashUsd, 2);
    const impactUsd = roundMoney(stressedValueUsd - baselineValueUsd, 2);
    const impactPct = baselineValueUsd > 0 ? roundMoney((impactUsd / baselineValueUsd) * 100, 2) : 0;

    let mostAffected = 'NONE';
    let largestAbs = 0;
    for (const [cls, val] of Object.entries(impactByClass)) {
      if (Math.abs(val) > largestAbs) {
        largestAbs = Math.abs(val);
        mostAffected = cls;
      }
    }

    return {
      scenarioId: sc.id,
      name: sc.name,
      description: sc.description,
      isHypotheticalScenario: true,
      baselineValueUsd,
      stressedValueUsd,
      impactUsd,
      impactPct,
      mostAffectedAssetClass: mostAffected,
      liquidityNote: sc.liquidityNote,
    };
  });
}

/**
 * Realistic Chronological Walk-Forward Backtester (No Look-Ahead Bias, Decimal-Safe Costs).
 */
export function runDeterministicBacktest(
  bars: OhlcvBar[],
  symbol: string,
  currency: string,
  config: BacktestConfig,
  runId: string
): BacktestResult {
  if (bars.length < Math.max(config.slowPeriod + 5, 30)) {
    throw new Error('Insufficient historical bars for requested walk-forward backtest.');
  }

  const splitIdx = Math.floor(bars.length * (config.inSampleSplitPct / 100));
  let cash = new Decimal(config.initialCapital);
  let positionQty = 0;
  let entryPrice = 0;
  let entryDate = '';
  let entryCosts = 0;
  let entryPartial = false;

  let totalCostsPaid = new Decimal(0);
  let partialFillsCount = 0;
  let peakEquity = config.initialCapital;
  let maxDrawdownPct = 0;

  const trades: BacktestResult['trades'] = [];
  const equityCurve: BacktestResult['equityCurve'] = [];
  const dailyReturns: number[] = [];

  const firstClose = bars[config.slowPeriod].close;
  let prevEquity = config.initialCapital;
  let splitEquity = config.initialCapital;

  for (let i = config.slowPeriod; i < bars.length - 1; i++) {
    const historySlice = bars.slice(0, i + 1);
    const closes = historySlice.map((b) => b.close);
    const currentBar = bars[i];
    const nextBar = bars[i + 1];

    let signal: 'BUY' | 'SELL' | 'HOLD' = 'HOLD';
    if (config.strategyType === 'SMA_CROSSOVER') {
      const fast = computeSMA(closes, config.fastPeriod);
      const slow = computeSMA(closes, config.slowPeriod);
      if (fast !== null && slow !== null) {
        if (fast > slow && positionQty === 0) signal = 'BUY';
        else if (fast < slow && positionQty > 0) signal = 'SELL';
      }
    } else if (config.strategyType === 'RSI_MEAN_REVERSION') {
      const rsi = computeRSI(closes, Math.max(5, config.fastPeriod));
      if (rsi !== null) {
        if (rsi < 35 && positionQty === 0) signal = 'BUY';
        else if (rsi > 65 && positionQty > 0) signal = 'SELL';
      }
    } else if (config.strategyType === 'BREAKOUT_MOMENTUM') {
      const lookback = closes.slice(-config.slowPeriod, -1);
      const highest = Math.max(...lookback);
      const lowest = Math.min(...lookback);
      if (currentBar.close > highest && positionQty === 0) signal = 'BUY';
      else if (currentBar.close < lowest && positionQty > 0) signal = 'SELL';
    }

    const totalCostBps = config.brokerageBps + config.exchangeTaxBps;
    const impactBps = config.slippageBps + config.spreadBps / 2;

    if (signal === 'BUY' && positionQty === 0) {
      const execPrice = new Decimal(nextBar.open).times(1 + impactBps / 10000).toDecimalPlaces(4).toNumber();
      const targetNotional = cash.times(config.positionSizePct).div(100);
      const rawQty = targetNotional.div(new Decimal(execPrice).times(1 + totalCostBps / 10000)).floor().toNumber();
      const liquidityCapQty = Math.max(1, Math.floor(nextBar.volume * (config.maxAdvParticipationPct / 100)));
      const fillQty = Math.min(rawQty, liquidityCapQty);
      if (fillQty > 0) {
        const isPartial = fillQty < rawQty;
        if (isPartial) partialFillsCount++;
        const notional = new Decimal(fillQty).times(execPrice);
        const fees = notional.times(totalCostBps).div(10000).toDecimalPlaces(2);
        if (notional.plus(fees).lte(cash)) {
          cash = cash.minus(notional).minus(fees).toDecimalPlaces(2);
          positionQty = fillQty;
          entryPrice = execPrice;
          entryDate = nextBar.barDate;
          entryCosts = fees.toNumber();
          entryPartial = isPartial;
          totalCostsPaid = totalCostsPaid.plus(fees);
        }
      }
    } else if (signal === 'SELL' && positionQty > 0) {
      const execPrice = new Decimal(nextBar.open).times(1 - impactBps / 10000).toDecimalPlaces(4).toNumber();
      const notional = new Decimal(positionQty).times(execPrice);
      const exitFees = notional.times(totalCostBps).div(10000).toDecimalPlaces(2);
      cash = cash.plus(notional).minus(exitFees).toDecimalPlaces(2);
      totalCostsPaid = totalCostsPaid.plus(exitFees);
      const grossPnl = new Decimal(execPrice).minus(entryPrice).times(positionQty).toDecimalPlaces(2).toNumber();
      const roundTripCosts = new Decimal(entryCosts).plus(exitFees).toDecimalPlaces(2).toNumber();
      trades.push({
        entryDate,
        exitDate: nextBar.barDate,
        entryPrice,
        exitPrice: execPrice,
        quantity: positionQty,
        grossPnl,
        costs: roundTripCosts,
        netPnl: new Decimal(grossPnl).minus(roundTripCosts).toDecimalPlaces(2).toNumber(),
        partialFill: entryPartial,
      });
      positionQty = 0;
    }

    const markEquity = cash.plus(new Decimal(positionQty).times(nextBar.close)).toDecimalPlaces(2).toNumber();
    if (markEquity > peakEquity) peakEquity = markEquity;
    const ddPct = peakEquity > 0 ? roundMoney(((peakEquity - markEquity) / peakEquity) * 100, 2) : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    if (prevEquity > 0) {
      dailyReturns.push((markEquity - prevEquity) / prevEquity);
    }
    prevEquity = markEquity;
    if (i === splitIdx) splitEquity = markEquity;

    const benchmarkVal = roundMoney((config.initialCapital * nextBar.close) / firstClose, 2);
    equityCurve.push({
      date: nextBar.barDate,
      equity: markEquity,
      benchmark: benchmarkVal,
      drawdownPct: ddPct,
      segment: i < splitIdx ? 'IN_SAMPLE' : 'OUT_OF_SAMPLE',
    });
  }

  const finalEquity = equityCurve[equityCurve.length - 1]?.equity ?? config.initialCapital;
  const totalReturnPct = roundMoney(((finalEquity - config.initialCapital) / config.initialCapital) * 100, 2);
  const inSampleReturnPct = roundMoney(((splitEquity - config.initialCapital) / config.initialCapital) * 100, 2);
  const outOfSampleReturnPct =
    splitEquity > 0 ? roundMoney(((finalEquity - splitEquity) / splitEquity) * 100, 2) : 0;

  const tradingDays = Math.max(1, equityCurve.length);
  const cagrPct = roundMoney(((finalEquity / config.initialCapital) ** (252 / tradingDays) - 1) * 100, 2);

  const meanRet = dailyReturns.reduce((a, b) => a + b, 0) / Math.max(1, dailyReturns.length);
  const stdRet = Math.sqrt(
    dailyReturns.reduce((a, r) => a + (r - meanRet) ** 2, 0) / Math.max(1, dailyReturns.length - 1)
  );
  const downsideRets = dailyReturns.filter((r) => r < 0);
  const downsideDev = Math.sqrt(
    downsideRets.reduce((a, r) => a + r * r, 0) / Math.max(1, downsideRets.length)
  );
  const sharpeRatio = stdRet > 0 ? roundMoney((meanRet / stdRet) * Math.sqrt(252), 2) : 0;
  const sortinoRatio = downsideDev > 0 ? roundMoney((meanRet / downsideDev) * Math.sqrt(252), 2) : 0;

  const wins = trades.filter((t) => t.netPnl > 0).length;
  const winRatePct = trades.length > 0 ? roundMoney((wins / trades.length) * 100, 1) : 0;

  return {
    runId,
    instrumentId: config.instrumentId,
    symbol,
    currency,
    strategyType: config.strategyType,
    dataMode: bars[0]?.dataMode ?? 'SIMULATED_RESEARCH',
    disclaimer:
      'Simulated walk-forward backtest including brokerage, exchange fees, spread, slippage, and liquidity caps. Past or simulated performance does not guarantee future returns.',
    totalReturnPct,
    inSampleReturnPct,
    outOfSampleReturnPct,
    cagrPct,
    sharpeRatio,
    sortinoRatio,
    maxDrawdownPct,
    winRatePct,
    totalTrades: trades.length,
    totalCostsPaid: totalCostsPaid.toDecimalPlaces(2).toNumber(),
    partialFillsCount,
    equityCurve,
    trades,
  };
}

export type TaxJurisdiction =
  | 'INDIA_FY2024_25'
  | 'INDIA_FY2025_26'
  | 'INDIA_FY2026_27'
  | 'US_FEDERAL_2025'
  | 'US_FEDERAL_2026';

export type UsFilingStatus = 'SINGLE' | 'MARRIED_FILING_JOINTLY' | 'HEAD_OF_HOUSEHOLD';

/**
 * Audited Jurisdiction-Aware Capital Gains Tax Estimator.
 * Preserves historical tax-year regimes and explicitly marks unverified future statutory years BLOCKED
 * rather than fabricating rates.
 */
export function estimateCapitalGainsTax(params: {
  jurisdiction: TaxJurisdiction;
  realizedShortTermGain: number;
  realizedLongTermGain: number;
  currency: string;
  filingStatus?: UsFilingStatus;
  taxableOrdinaryIncome?: number;
}) {
  const st = new Decimal(Math.max(0, params.realizedShortTermGain));
  const lt = new Decimal(Math.max(0, params.realizedLongTermGain));

  if (params.jurisdiction === 'INDIA_FY2026_27') {
    return {
      jurisdiction: params.jurisdiction,
      effectiveRuleVersion: 'IN-FY2627-UNVERIFIED',
      verificationStatus: 'BLOCKED_UNVERIFIED_RULE' as const,
      currency: params.currency,
      shortTermTax: null,
      longTermTax: null,
      cessOrSurcharge: null,
      exemptionApplied: null,
      totalEstimatedTax: null,
      disclaimer:
        'BLOCKED: Authoritative India Finance Act 2026 (FY 2026–27) statutory capital gains rates have not been independently loaded and verified into the rule registry. Do not treat as a current tax estimate; use verified historical FY 2025–26 or consult a Chartered Accountant.',
    };
  }

  if (params.jurisdiction === 'INDIA_FY2024_25' || params.jurisdiction === 'INDIA_FY2025_26') {
    const ltcgExemption = new Decimal(125000); // Finance (No. 2) Act, 2024 — ₹1.25L exemption u/s 112A (post-23 Jul 2024)
    const taxableLt = Decimal.max(0, lt.minus(ltcgExemption));
    const stTax = st.times('0.20').toDecimalPlaces(2); // 20% u/s 111A
    const ltTax = taxableLt.times('0.125').toDecimalPlaces(2); // 12.5% u/s 112A
    const cess = stTax.plus(ltTax).times('0.04').toDecimalPlaces(2); // 4% Health & Education Cess
    const totalEstimatedTax = stTax.plus(ltTax).plus(cess).toDecimalPlaces(2);
    return {
      jurisdiction: params.jurisdiction,
      effectiveRuleVersion: params.jurisdiction === 'INDIA_FY2024_25' ? 'IN-FA2024-POSTJUL23-FY2425-v1' : 'IN-FA2024-FY2526-v1',
      verificationStatus: 'VERIFIED_STATUTORY_REFERENCE' as const,
      currency: params.currency,
      shortTermTax: stTax.toNumber(),
      longTermTax: ltTax.toNumber(),
      cessOrSurcharge: cess.toNumber(),
      exemptionApplied: Decimal.min(lt, ltcgExemption).toNumber(),
      totalEstimatedTax: totalEstimatedTax.toNumber(),
      disclaimer:
        'Informational listed-equity capital gains estimate under India Finance (No. 2) Act 2024 rules (20% STCG u/s 111A, 12.5% LTCG u/s 112A above ₹1.25L + 4% cess; excludes surcharge & non-equity assets). Consult a Chartered Accountant.',
    };
  }

  // US Federal configurable by tax year & filing status
  const filingStatus: UsFilingStatus = params.filingStatus ?? 'SINGLE';
  const baseIncome = new Decimal(Math.max(0, params.taxableOrdinaryIncome ?? 120000));

  // IRS Rev. Proc. 2024-40 (2025 Tax Year LTCG thresholds)
  const us2025Thresholds: Record<UsFilingStatus, { zeroMax: number; fifteenMax: number; stMarginal: string }> = {
    SINGLE: { zeroMax: 48350, fifteenMax: 533400, stMarginal: '0.24' },
    MARRIED_FILING_JOINTLY: { zeroMax: 96700, fifteenMax: 600050, stMarginal: '0.22' },
    HEAD_OF_HOUSEHOLD: { zeroMax: 64750, fifteenMax: 566700, stMarginal: '0.24' },
  };

  if (params.jurisdiction === 'US_FEDERAL_2025') {
    const t = us2025Thresholds[filingStatus];
    const stTax = st.times(t.stMarginal).toDecimalPlaces(2);
    const totalIncomeWithLt = baseIncome.plus(st).plus(lt);
    let ltRate = new Decimal('0.15');
    if (totalIncomeWithLt.lte(t.zeroMax)) ltRate = new Decimal('0.00');
    else if (totalIncomeWithLt.gt(t.fifteenMax)) ltRate = new Decimal('0.20');
    const ltTax = lt.times(ltRate).toDecimalPlaces(2);
    const totalEstimatedTax = stTax.plus(ltTax).toDecimalPlaces(2);

    return {
      jurisdiction: params.jurisdiction,
      filingStatus,
      effectiveRuleVersion: `US-IRS-REVPROC-2024-40-TY2025-${filingStatus}`,
      verificationStatus: 'VERIFIED_STATUTORY_REFERENCE' as const,
      currency: params.currency,
      shortTermTax: stTax.toNumber(),
      longTermTax: ltTax.toNumber(),
      cessOrSurcharge: 0,
      exemptionApplied: 0,
      totalEstimatedTax: totalEstimatedTax.toNumber(),
      disclaimer:
        `Informational US Federal 2025 estimate (${filingStatus}, IRS Rev. Proc. 2024-40 LTCG thresholds, excludes state tax & 3.8% NIIT). Consult a CPA.`,
    };
  }

  // US_FEDERAL_2026 — keep explicit non-verified status so future inflation adjustments are not misrepresented
  const ref = us2025Thresholds[filingStatus];
  const stTax = st.times(ref.stMarginal).toDecimalPlaces(2);
  const ltTax = lt.times('0.15').toDecimalPlaces(2);
  const totalEstimatedTax = stTax.plus(ltTax).toDecimalPlaces(2);
  return {
    jurisdiction: params.jurisdiction,
    filingStatus,
    effectiveRuleVersion: `US-FED-2026-UNVERIFIED-REF-${filingStatus}`,
    verificationStatus: 'BLOCKED_UNVERIFIED_RULE' as const,
    currency: params.currency,
    shortTermTax: stTax.toNumber(),
    longTermTax: ltTax.toNumber(),
    cessOrSurcharge: 0,
    exemptionApplied: 0,
    totalEstimatedTax: totalEstimatedTax.toNumber(),
    disclaimer:
      'UNVERIFIED REFERENCE ONLY (BLOCKED FOR OFFICIAL USE): 2026 IRS Rev. Proc. inflation-adjusted brackets are not authoritatively verified in this build. Displayed values use prior-year reference rates; consult a CPA.',
  };
}

/**
 * Deterministic Behavioural Risk Detector on trade / journal entries.
 */
export function detectBehaviouralRisks(
  entries: Array<{ createdAtUtc: string; outcomePnl: number | null; emotionTag: string }>
) {
  const warnings: Array<{ code: string; severity: 'WARNING' | 'CRITICAL'; message: string }> = [];
  const sorted = [...entries].sort((a, b) => a.createdAtUtc.localeCompare(b.createdAtUtc));

  let consecutiveLosses = 0;
  let revengeTriggerCount = 0;
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i];
    if ((e.outcomePnl ?? 0) < 0) {
      consecutiveLosses++;
      if (i + 1 < sorted.length) {
        const dtHours =
          (new Date(sorted[i + 1].createdAtUtc).getTime() - new Date(e.createdAtUtc).getTime()) / 3600000;
        if (dtHours >= 0 && dtHours < 4 && consecutiveLosses >= 2) {
          revengeTriggerCount++;
        }
      }
    } else if ((e.outcomePnl ?? 0) > 0) {
      consecutiveLosses = 0;
    }
  }

  if (revengeTriggerCount > 0) {
    warnings.push({
      code: 'REVENGE_TRADING_PATTERN',
      severity: 'CRITICAL',
      message: `Detected ${revengeTriggerCount} rapid re-entry sequence(s) within 4 hours after consecutive losses. Consider enabling Capital Preservation Mode.`,
    });
  }

  const emotionalCount = entries.filter((e) =>
    ['FOMO', 'ANXIOUS', 'REVENGE', 'IMPULSIVE'].includes(e.emotionTag.toUpperCase())
  ).length;
  if (emotionalCount >= 2) {
    warnings.push({
      code: 'EMOTIONAL_EXECUTION_BIAS',
      severity: 'WARNING',
      message: `${emotionalCount} recent journal entries tagged with elevated emotional stress (FOMO/Anxious/Impulsive).`,
    });
  }

  return warnings;
}
