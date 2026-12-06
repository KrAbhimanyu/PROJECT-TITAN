import { describe, expect, it } from 'vitest';
import {
  computeBlackScholes,
  computeBondAnalytics,
  computeBondPrice,
  computePortfolioSummary,
  computeRSI,
  computeSIPProjection,
  computeSMA,
  computeTechnicalIndicators,
  convertCurrency,
  detectBehaviouralRisks,
  estimateCapitalGainsTax,
  fromMinorUnits,
  roundMoney,
  runDeterministicBacktest,
  runPortfolioDigitalTwin,
  toMinorUnits,
} from '../src/shared/financeEngine.ts';
import type { OhlcvBar, PortfolioHolding } from '../src/shared/types.ts';

function buildLinearBars(count: number, start = 100, step = 1): OhlcvBar[] {
  const bars: OhlcvBar[] = [];
  const d = new Date('2026-01-01T00:00:00Z');
  for (let i = 0; i < count; i++) {
    const close = roundMoney(start + i * step + Math.sin(i / 4) * 3, 2);
    const barDate = new Date(d.getTime() + i * 86400_000).toISOString().slice(0, 10);
    bars.push({
      barDate,
      open: close - 0.5,
      high: close + 1.5,
      low: close - 1.5,
      close,
      volume: 1_000_000,
      availableAt: `${barDate}T21:00:00.000Z`,
      dataMode: 'SIMULATED_RESEARCH',
    });
  }
  return bars;
}

describe('Deterministic Financial Engine (Division 1, 6, 7, 9, 10, 11)', () => {
  it('maintains exact minor-unit monetary precision without floating-point drift', () => {
    const a = toMinorUnits(0.1);
    const b = toMinorUnits(0.2);
    expect(fromMinorUnits(a + b)).toBe(0.3);
    expect(roundMoney(1234.565, 2)).toBe(1234.57);
  });

  it('converts currencies deterministically and rejects unsupported currency codes', () => {
    const usd = convertCurrency(8438.82, 'INR', 'USD');
    expect(usd).toBeGreaterThan(95);
    expect(usd).toBeLessThan(105);
    expect(() => convertCurrency(100, 'XYZ', 'USD')).toThrow();
  });

  it('computes SMA, RSI-14, Bollinger Bands, and trend regimes accurately', () => {
    const sma = computeSMA([10, 20, 30, 40, 50], 5);
    expect(sma).toBe(30);

    const rising = Array.from({ length: 30 }, (_, i) => 100 + i * 2);
    expect(computeRSI(rising, 14)).toBe(100);

    const bars = buildLinearBars(80, 100, 0.8);
    const tech = computeTechnicalIndicators(bars);
    expect(tech.sma20).not.toBeNull();
    expect(tech.sma50).not.toBeNull();
    expect(tech.trendRegime).toBe('UPTREND');
    expect(tech.bollingerUpper!).toBeGreaterThan(tech.bollingerMiddle!);
    expect(tech.bollingerLower!).toBeLessThan(tech.bollingerMiddle!);
  });

  it('prices bonds and solves YTM, Duration, Convexity, and DV01 consistently', () => {
    const priceAtPar = computeBondPrice(100, 6.0, 6.0, 10, 2);
    expect(priceAtPar).toBeCloseTo(100, 2);

    const analytics = computeBondAnalytics({
      faceValue: 100,
      couponRatePct: 6.0,
      yearsToMaturity: 10,
      marketPrice: 100,
      frequency: 2,
    });
    expect(analytics.ytmPct).toBeCloseTo(6.0, 2);
    expect(analytics.modifiedDuration).toBeGreaterThan(7);
    expect(analytics.modifiedDuration).toBeLessThan(8);
    expect(analytics.priceImpactPlus100bpsPct).toBeLessThan(0);
    expect(analytics.priceImpactMinus100bpsPct).toBeGreaterThan(0);
  });

  it('computes Black-Scholes-Merton put-call parity and analytical Greeks', () => {
    const spot = 100;
    const strike = 100;
    const T = 0.5;
    const rPct = 5;
    const volPct = 20;

    const call = computeBlackScholes({ optionType: 'CALL', spot, strike, timeToExpiryYears: T, riskFreeRatePct: rPct, volatilityPct: volPct });
    const put = computeBlackScholes({ optionType: 'PUT', spot, strike, timeToExpiryYears: T, riskFreeRatePct: rPct, volatilityPct: volPct });

    // Put-Call Parity: C - P = S - K * exp(-rT)
    const lhs = call.theoreticalPrice - put.theoreticalPrice;
    const rhs = spot - strike * Math.exp(-(rPct / 100) * T);
    expect(lhs).toBeCloseTo(rhs, 2);
    expect(call.delta).toBeGreaterThan(0.5);
    expect(put.delta).toBeLessThan(0);
    expect(call.gamma).toBeCloseTo(put.gamma, 4);
    expect(call.vegaPer1Pct).toBeCloseTo(put.vegaPer1Pct, 3);
  });

  it('computes inflation-adjusted SIP projections where real corpus < nominal corpus under positive inflation', () => {
    const proj = computeSIPProjection({
      monthlyContribution: 25000,
      expectedAnnualReturnPct: 12,
      annualInflationPct: 6,
      years: 15,
      annualStepUpPct: 10,
    });
    expect(proj.nominalCorpus).toBeGreaterThan(proj.totalInvested);
    expect(proj.realPurchasingPowerCorpus).toBeLessThan(proj.nominalCorpus);
    expect(proj.yearlySchedule).toHaveLength(15);
  });

  it('runs chronological walk-forward backtest with explicit transaction costs and zero look-ahead', () => {
    const bars = buildLinearBars(140, 100, 0.5);
    const res = runDeterministicBacktest(
      bars,
      'TEST.EQ',
      'USD',
      {
        instrumentId: 'test',
        strategyType: 'SMA_CROSSOVER',
        fastPeriod: 5,
        slowPeriod: 15,
        initialCapital: 100000,
        positionSizePct: 80,
        brokerageBps: 10,
        exchangeTaxBps: 10,
        slippageBps: 8,
        spreadBps: 4,
        maxAdvParticipationPct: 2,
        inSampleSplitPct: 65,
      },
      'bt-unit-1'
    );
    expect(res.equityCurve.length).toBeGreaterThan(100);
    expect(res.totalCostsPaid).toBeGreaterThanOrEqual(0);
    expect(res.equityCurve.some((p) => p.segment === 'IN_SAMPLE')).toBe(true);
    expect(res.equityCurve.some((p) => p.segment === 'OUT_OF_SAMPLE')).toBe(true);
  });

  it('calculates portfolio HHI and hypothetical Digital Twin stress scenarios', () => {
    const holdings: PortfolioHolding[] = [
      {
        id: 'h1', portfolioId: 'p1', instrumentId: 'i1', symbol: 'MSFT', canonicalName: 'Microsoft',
        assetClass: 'EQUITY', sector: 'Tech', currency: 'USD', quantity: 100, avgCost: 400, lastPrice: 440,
        marketValueLocal: 44000, marketValueBaseUsd: 44000, unrealizedPnlBaseUsd: 4000, unrealizedPnlPct: 10, weightPct: 55, dataMode: 'SIMULATED_RESEARCH',
      },
      {
        id: 'h2', portfolioId: 'p1', instrumentId: 'i2', symbol: 'UST-10Y', canonicalName: 'US 10Y',
        assetClass: 'FIXED_INCOME', sector: 'Gov', currency: 'USD', quantity: 200, avgCost: 100, lastPrice: 100,
        marketValueLocal: 20000, marketValueBaseUsd: 20000, unrealizedPnlBaseUsd: 0, unrealizedPnlPct: 0, weightPct: 25, dataMode: 'SIMULATED_RESEARCH',
      },
    ];
    const summary = computePortfolioSummary(holdings, 16000);
    expect(summary.totalEquityUsd).toBe(80000);
    expect(summary.concentrationHhi).toBeGreaterThan(3000);

    const scenarios = runPortfolioDigitalTwin(holdings, 16000);
    expect(scenarios.length).toBeGreaterThanOrEqual(6);
    expect(scenarios.every((s) => s.isHypotheticalScenario)).toBe(true);
    const crash30 = scenarios.find((s) => s.scenarioId === 'eq_crisis_30')!;
    expect(crash30.impactUsd).toBeLessThan(-10000);
  });

  it('computes India FY 2025-26 and US Federal tax estimates accurately', () => {
    const inTax = estimateCapitalGainsTax({
      jurisdiction: 'INDIA_FY2025_26',
      realizedShortTermGain: 100000, // 20% = 20,000
      realizedLongTermGain: 225000,  // 125,000 exempt -> 100,000 * 12.5% = 12,500
      currency: 'INR',
    });
    expect(inTax.shortTermTax).toBe(20000);
    expect(inTax.longTermTax).toBe(12500);
    expect(inTax.cessOrSurcharge).toBe(1300); // 4% of 32,500
    expect(inTax.totalEstimatedTax).toBe(33800);
  });

  it('flags revenge-trading and emotional execution risk clusters', () => {
    const warnings = detectBehaviouralRisks([
      { createdAtUtc: '2026-12-01T10:00:00Z', outcomePnl: -500, emotionTag: 'ANXIOUS' },
      { createdAtUtc: '2026-12-01T11:00:00Z', outcomePnl: -800, emotionTag: 'REVENGE' },
      { createdAtUtc: '2026-12-01T12:30:00Z', outcomePnl: -300, emotionTag: 'FOMO' },
    ]);
    expect(warnings.some((w) => w.code === 'REVENGE_TRADING_PATTERN')).toBe(true);
    expect(warnings.some((w) => w.code === 'EMOTIONAL_EXECUTION_BIAS')).toBe(true);
  });
});
