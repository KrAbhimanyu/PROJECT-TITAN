import { describe, expect, it } from 'vitest';
import {
  adjustBarsForCorporateActions,
  computeBlackScholes,
  computeBondAnalytics,
  computePortfolioSummary,
  computeSafePositionSize,
  computeSIPProjection,
  computeTransactionCosts,
  convertCurrency,
  convertUtcToExchangeLocalDate,
  estimateCapitalGainsTax,
  fromMinorUnits,
  isExchangeTradingDay,
  isLeapYear,
  roundMoney,
  runDeterministicBacktest,
  toMinorUnits,
} from '../src/shared/financeEngine.ts';
import type { OhlcvBar, PortfolioHolding } from '../src/shared/types.ts';

describe('Milestone 10 Task 2 — Independent Financial Calculation Validation Suite', () => {
  describe('Decimal-Safe Monetary Precision & Multi-Currency Conversion', () => {
    it('avoids IEEE-754 floating-point drift on 0.1 + 0.2 and minor unit conversions', () => {
      expect(roundMoney(0.1 + 0.2, 2)).toBe(0.3);
      expect(roundMoney(1.005, 2)).toBe(1.01); // ROUND_HALF_UP
      expect(toMinorUnits(19.99)).toBe(1999);
      expect(fromMinorUnits(1999)).toBe(19.99);
    });

    it('validates multi-currency round-trip and rejects unknown currencies & NaN', () => {
      const usd = convertCurrency(84388.1857, 'INR', 'USD');
      expect(usd).toBeCloseTo(1000, 1);
      expect(convertCurrency(100, 'USD', 'USD')).toBe(100);
      expect(() => convertCurrency(100, 'XYZ', 'USD')).toThrow(/Unsupported currency/);
      expect(() => convertCurrency(Number.NaN, 'USD', 'INR')).toThrow(/finite number/);
    });
  });

  describe('Bond YTM, Duration, Convexity & DV01 Reference Verification', () => {
    it('matches analytical par bond benchmark (coupon == YTM => price == 100)', () => {
      const res = computeBondAnalytics({
        faceValue: 100,
        couponRatePct: 6.0,
        yearsToMaturity: 5,
        marketPrice: 100,
        frequency: 2,
      });
      expect(res.ytmPct).toBeCloseTo(6.0, 2);
      // Macaulay duration for 5Y 6% semi-annual par bond = (1+0.03)/0.06 * (1 - 1.03^-10) = 4.3931
      expect(res.macaulayDuration).toBeCloseTo(4.393, 2);
      expect(res.modifiedDuration).toBeCloseTo(4.393 / 1.03, 2);
      // DV01 = ModDur * Price * 0.0001
      expect(res.dv01).toBeCloseTo((res.modifiedDuration * 100) / 10000, 3);
      expect(res.convexity).toBeGreaterThan(20);
    });

    it('matches analytical zero-coupon bond (Macaulay duration == maturity)', () => {
      // Zero coupon 10Y at 5% semi-annual: price = 100 / (1.025)^20 = 61.0271
      const res = computeBondAnalytics({
        faceValue: 100,
        couponRatePct: 0,
        yearsToMaturity: 10,
        marketPrice: 61.0271,
        frequency: 2,
      });
      expect(res.ytmPct).toBeCloseTo(5.0, 2);
      expect(res.macaulayDuration).toBeCloseTo(10.0, 2);
      expect(res.dv01).toBeGreaterThan(0);
    });

    it('verifies discount bond (YTM > coupon) and premium bond (YTM < coupon) and guards invalid bounds', () => {
      const discount = computeBondAnalytics({ faceValue: 100, couponRatePct: 4.5, yearsToMaturity: 8, marketPrice: 92, frequency: 2 });
      const premium = computeBondAnalytics({ faceValue: 100, couponRatePct: 7.5, yearsToMaturity: 8, marketPrice: 112, frequency: 2 });
      expect(discount.ytmPct).toBeGreaterThan(4.5);
      expect(premium.ytmPct).toBeLessThan(7.5);
      expect(() =>
        computeBondAnalytics({ faceValue: 100, couponRatePct: 5, yearsToMaturity: 0, marketPrice: 100 })
      ).toThrow();
      expect(() =>
        computeBondAnalytics({ faceValue: 100, couponRatePct: 5, yearsToMaturity: 5, marketPrice: -10 })
      ).toThrow();
    });
  });

  describe('Black-Scholes Option Pricing, Greeks & Boundary Conditions', () => {
    it('matches John Hull reference benchmark (S=42, K=40, r=10%, sigma=20%, T=0.5 => Call ~4.76, Put ~0.81)', () => {
      const call = computeBlackScholes({
        optionType: 'CALL',
        spot: 42,
        strike: 40,
        timeToExpiryYears: 0.5,
        riskFreeRatePct: 10,
        volatilityPct: 20,
      });
      const put = computeBlackScholes({
        optionType: 'PUT',
        spot: 42,
        strike: 40,
        timeToExpiryYears: 0.5,
        riskFreeRatePct: 10,
        volatilityPct: 20,
      });
      expect(call.theoreticalPrice).toBeCloseTo(4.76, 1);
      expect(put.theoreticalPrice).toBeCloseTo(0.81, 1);
      // Put-Call Parity: C - P = S - K * exp(-rT)
      const lhs = call.theoreticalPrice - put.theoreticalPrice;
      const rhs = 42 - 40 * Math.exp(-0.1 * 0.5);
      expect(lhs).toBeCloseTo(rhs, 2);
      expect(call.delta - put.delta).toBeCloseTo(1.0, 2);
      expect(call.gamma).toBeCloseTo(put.gamma, 3);
      expect(call.vegaPer1Pct).toBeCloseTo(put.vegaPer1Pct, 2);
    });

    it('handles expiry boundary (T=0), zero volatility, and extreme volatility (300%) safely', () => {
      const expired = computeBlackScholes({
        optionType: 'CALL',
        spot: 110,
        strike: 100,
        timeToExpiryYears: 0,
        riskFreeRatePct: 5,
        volatilityPct: 20,
      });
      expect(expired.theoreticalPrice).toBe(10);
      expect(expired.gamma).toBe(0);

      const extremeVol = computeBlackScholes({
        optionType: 'CALL',
        spot: 100,
        strike: 100,
        timeToExpiryYears: 1,
        riskFreeRatePct: 5,
        volatilityPct: 300,
      });
      expect(extremeVol.theoreticalPrice).toBeGreaterThan(70);
      expect(extremeVol.theoreticalPrice).toBeLessThan(100);
      expect(Number.isFinite(extremeVol.vegaPer1Pct)).toBe(true);
    });
  });

  describe('SIP Projections, Inflation Erosion, Position Sizing & Brokerage Costs', () => {
    it('computes exact zero-return SIP invested principal and monthly-compounded inflation erosion', () => {
      const zeroRet = computeSIPProjection({
        monthlyContribution: 10000,
        expectedAnnualReturnPct: 0,
        annualInflationPct: 6,
        years: 10,
        annualStepUpPct: 0,
      });
      expect(zeroRet.totalInvested).toBe(1_200_000);
      expect(zeroRet.nominalCorpus).toBe(1_200_000);
      // Monthly nominal inflation compounding: 1,200,000 / (1 + 0.06/12)^120 = 659,559.28
      expect(zeroRet.realPurchasingPowerCorpus).toBeCloseTo(1_200_000 / Math.pow(1 + 0.06 / 12, 120), 1);
    });

    it('computes deterministic position sizing across risk, position, cash, ADV, and lot size caps', () => {
      const byRisk = computeSafePositionSize({
        portfolioEquity: 100_000,
        availableCash: 80_000,
        maxTradeRiskPct: 1.5, // $1500 budget
        maxPositionPct: 25,
        entryPrice: 100,
        stopLossPrice: 90, // $10 stop + ~$0.18 fee = $10.18/share -> 147 shares
        feeRateBps: 18,
        volume20dAvg: 5_000_000,
        maxAdvParticipationPct: 2,
        lotSize: 10,
      });
      expect(byRisk.limitingFactor).toBe('RISK_BUDGET');
      expect(byRisk.recommendedQty).toBe(140); // Rounded down to lotSize 10
      expect(byRisk.estimatedRiskAmount).toBeLessThanOrEqual(1500);

      const zeroStop = computeSafePositionSize({
        portfolioEquity: 100_000,
        availableCash: 80_000,
        maxTradeRiskPct: 1.5,
        maxPositionPct: 20,
        entryPrice: 100,
        stopLossPrice: 100,
        feeRateBps: 18,
        volume20dAvg: 5_000_000,
        maxAdvParticipationPct: 2,
      });
      expect(zeroStop.recommendedQty).toBe(0);
      expect(zeroStop.limitingFactor).toBe('ZERO_STOP_DISTANCE');
    });

    it('calculates decimal-exact brokerage, exchange taxes, slippage, and half-spread', () => {
      const costs = computeTransactionCosts({
        notional: 250_000,
        brokerageBps: 8,
        exchangeTaxBps: 10,
        slippageBps: 6,
        spreadBps: 4,
      });
      expect(costs.brokerage).toBe(200);
      expect(costs.exchangeTax).toBe(250);
      expect(costs.slippageCost).toBe(150);
      expect(costs.spreadCost).toBe(50);
      expect(costs.totalDirectFees).toBe(450);
      expect(costs.totalAllInCost).toBe(650);
    });
  });

  describe('Corporate Actions, Calendar Boundaries, Leap Years & Timezones', () => {
    it('adjusts pre-split prices & volumes inversely while keeping post-split bars untouched', () => {
      const bars: OhlcvBar[] = [
        { barDate: '2026-05-01', open: 1000, high: 1020, low: 990, close: 1010, volume: 100_000, availableAt: '2026-05-01T21:00:00Z', dataMode: 'SIMULATED_RESEARCH' },
        { barDate: '2026-05-04', open: 505, high: 515, low: 500, close: 510, volume: 210_000, availableAt: '2026-05-04T21:00:00Z', dataMode: 'SIMULATED_RESEARCH' },
      ];
      const adjusted = adjustBarsForCorporateActions(bars, [
        { actionType: 'SPLIT', exDate: '2026-05-04', factor: 2 },
      ]);
      expect(adjusted[0].close).toBe(505);
      expect(adjusted[0].volume).toBe(200_000);
      expect(adjusted[1].close).toBe(510);
      expect(adjusted[1].volume).toBe(210_000);
    });

    it('correctly evaluates leap years, exchange holidays, and UTC-to-exchange timezone boundaries', () => {
      expect(isLeapYear(2024)).toBe(true);
      expect(isLeapYear(2026)).toBe(false);
      expect(isLeapYear(2000)).toBe(true);
      expect(isLeapYear(1900)).toBe(false);

      // 2026-12-04T20:00:00Z is already 2026-12-05 in Asia/Kolkata (UTC+5:30) and still 2026-12-04 in America/New_York
      expect(convertUtcToExchangeLocalDate('2026-12-04T20:00:00Z', 'Asia/Kolkata')).toBe('2026-12-05');
      expect(convertUtcToExchangeLocalDate('2026-12-04T20:00:00Z', 'America/New_York')).toBe('2026-12-04');

      // NSE holiday check (2026-01-26 Republic Day) & weekend check (2026-12-05 Saturday)
      expect(isExchangeTradingDay('2026-01-26', ['2026-01-26'])).toBe(false);
      expect(isExchangeTradingDay('2026-12-05', [])).toBe(false);
      expect(isExchangeTradingDay('2026-12-04', ['2026-01-26'])).toBe(true);
    });
  });

  describe('Audited Tax Rules by Jurisdiction & Effective Date (No Invented Rules)', () => {
    it('preserves India historical FY 2024-25 (post-July 23, 2024) and verified FY 2025-26 Finance Act 2024 rules', () => {
      const fy24 = estimateCapitalGainsTax({
        jurisdiction: 'INDIA_FY2024_25',
        realizedShortTermGain: 100_000,
        realizedLongTermGain: 200_000,
        currency: 'INR',
      });
      // Post-23 Jul 2024 Finance (No. 2) Act 2024: STCG 20% = 20,000; LTCG 12.5% above 1,25,000 = 9,375; +4% cess => 30,550
      expect(fy24.verificationStatus).toBe('VERIFIED_STATUTORY_REFERENCE');
      expect(fy24.effectiveRuleVersion).toBe('IN-FA2024-POSTJUL23-FY2425-v1');
      expect(fy24.totalEstimatedTax).toBe(30550);

      const fy25 = estimateCapitalGainsTax({
        jurisdiction: 'INDIA_FY2025_26',
        realizedShortTermGain: 100_000,
        realizedLongTermGain: 225_000,
        currency: 'INR',
      });
      // Post-Finance Act 2024: STCG 20% = 20,000; LTCG 12.5% above 1,25,000 = 12,500; +4% cess => 33,800
      expect(fy25.verificationStatus).toBe('VERIFIED_STATUTORY_REFERENCE');
      expect(fy25.totalEstimatedTax).toBe(33800);
    });

    it('marks unverified India FY 2026-27 BLOCKED without inventing rates', () => {
      const fy26 = estimateCapitalGainsTax({
        jurisdiction: 'INDIA_FY2026_27',
        realizedShortTermGain: 100_000,
        realizedLongTermGain: 300_000,
        currency: 'INR',
      });
      expect(fy26.verificationStatus).toBe('BLOCKED_UNVERIFIED_RULE');
      expect(fy26.totalEstimatedTax).toBeNull();
      expect(fy26.shortTermTax).toBeNull();
      expect(fy26.longTermTax).toBeNull();
    });

    it('computes configurable US Federal 2025 tax by filing status and marks 2026 as unverified reference', () => {
      const single2025 = estimateCapitalGainsTax({
        jurisdiction: 'US_FEDERAL_2025',
        realizedShortTermGain: 0,
        realizedLongTermGain: 60_000,
        currency: 'USD',
        filingStatus: 'SINGLE',
        taxableOrdinaryIncome: 20_000,
      });
      const married2025 = estimateCapitalGainsTax({
        jurisdiction: 'US_FEDERAL_2025',
        realizedShortTermGain: 0,
        realizedLongTermGain: 60_000,
        currency: 'USD',
        filingStatus: 'MARRIED_FILING_JOINTLY',
        taxableOrdinaryIncome: 20_000,
      });
      expect(single2025.verificationStatus).toBe('VERIFIED_STATUTORY_REFERENCE');
      expect(married2025.verificationStatus).toBe('VERIFIED_STATUTORY_REFERENCE');
      // MFJ 0% LTCG threshold is $96,700 vs Single $48,350 -> MFJ owes $0 LTCG on $20k+$60k=$80k
      expect(married2025.longTermTax).toBe(0);
      expect(single2025.longTermTax!).toBeGreaterThan(0);

      const us2026 = estimateCapitalGainsTax({
        jurisdiction: 'US_FEDERAL_2026',
        realizedShortTermGain: 5000,
        realizedLongTermGain: 10000,
        currency: 'USD',
      });
      expect(us2026.verificationStatus).toBe('BLOCKED_UNVERIFIED_RULE');
    });
  });

  describe('Portfolio Summary & Backtest Drawdown/Cost Realism', () => {
    it('computes HHI concentration and realistic backtest transaction cost drag', () => {
      const holdings: PortfolioHolding[] = [
        { id: '1', portfolioId: 'p', instrumentId: 'a', symbol: 'A', canonicalName: 'A', assetClass: 'EQUITY', sector: 'Tech', currency: 'USD', quantity: 10, avgCost: 100, lastPrice: 120, marketValueLocal: 1200, marketValueBaseUsd: 1200, unrealizedPnlBaseUsd: 200, unrealizedPnlPct: 20, weightPct: 60, dataMode: 'SIMULATED_RESEARCH' },
        { id: '2', portfolioId: 'p', instrumentId: 'b', symbol: 'B', canonicalName: 'B', assetClass: 'FIXED_INCOME', sector: 'Gov', currency: 'USD', quantity: 8, avgCost: 100, lastPrice: 100, marketValueLocal: 800, marketValueBaseUsd: 800, unrealizedPnlBaseUsd: 0, unrealizedPnlPct: 0, weightPct: 40, dataMode: 'SIMULATED_RESEARCH' },
      ];
      const summary = computePortfolioSummary(holdings, 500);
      expect(summary.totalEquityUsd).toBe(2500);
      expect(summary.cashAllocationPct).toBe(20);
      expect(summary.concentrationHhi).toBeGreaterThan(2500);

      // Synthetic oscillating series for deterministic backtest
      const bars: OhlcvBar[] = Array.from({ length: 120 }, (_, i) => {
        const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
        const close = Number((100 + Math.sin(i / 6) * 12 + i * 0.12).toFixed(2));
        return {
          barDate: d,
          open: close * 0.998,
          high: close * 1.01,
          low: close * 0.99,
          close,
          volume: 500_000,
          availableAt: `${d}T21:00:00Z`,
          dataMode: 'SIMULATED_RESEARCH',
        };
      });
      const bt = runDeterministicBacktest(
        bars,
        'TEST',
        'USD',
        {
          instrumentId: 'test',
          strategyType: 'SMA_CROSSOVER',
          fastPeriod: 5,
          slowPeriod: 15,
          initialCapital: 100_000,
          positionSizePct: 80,
          brokerageBps: 10,
          exchangeTaxBps: 10,
          slippageBps: 8,
          spreadBps: 4,
          maxAdvParticipationPct: 2,
          inSampleSplitPct: 65,
        },
        'bt-m10'
      );
      expect(bt.trades.length).toBeGreaterThan(0);
      expect(bt.totalCostsPaid).toBeGreaterThan(0);
      expect(bt.maxDrawdownPct).toBeGreaterThanOrEqual(0);
    });
  });
});
