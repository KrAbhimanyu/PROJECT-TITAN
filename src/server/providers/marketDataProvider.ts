import type Database from 'better-sqlite3';
import type {
  AssetClass,
  CorporateAction,
  DataMode,
  ExchangeInfo,
  FundamentalSnapshot,
  Instrument,
  OhlcvBar,
} from '../../shared/types.ts';
import { roundMoney } from '../../shared/financeEngine.ts';

export interface ProviderHealthStatus {
  providerId: string;
  name: string;
  assetCoverage: string;
  dataMode: DataMode;
  licenseStatus: 'ACTIVE_SIMULATED_REFERENCE' | 'UNCONFIGURED_REQUIRES_KEY';
  freshnessSeconds: number;
  liveExecutionAllowed: boolean;
  note: string;
}

export function getProviderHealthStatuses(): ProviderHealthStatus[] {
  const hasAlphaVantage = Boolean(process.env.ALPHAVANTAGE_API_KEY?.trim());
  const hasFinnhub = Boolean(process.env.FINNHUB_API_KEY?.trim());
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim());

  return [
    {
      providerId: 'titan-reference-sim-v1',
      name: 'TITAN Deterministic Multi-Asset Research Dataset',
      assetCoverage: 'NSE, BSE, NYSE, NASDAQ, LSE, TSE, Bonds, FX, Commodities, ETFs, Options, Digital Assets',
      dataMode: 'SIMULATED_RESEARCH',
      licenseStatus: 'ACTIVE_SIMULATED_REFERENCE',
      freshnessSeconds: 0,
      liveExecutionAllowed: false,
      note: 'Reproducible historical OHLCV and multi-asset benchmark series for research, backtesting, and paper simulation. Explicitly never represented as live exchange quotes.',
    },
    {
      providerId: 'nse-bse-licensed-adapter',
      name: 'NSE / BSE Official Market Data Feed Adapter',
      assetCoverage: 'India Equities, Indices, F&O, G-Secs',
      dataMode: 'SIMULATED_RESEARCH',
      licenseStatus: 'UNCONFIGURED_REQUIRES_KEY',
      freshnessSeconds: 999999,
      liveExecutionAllowed: false,
      note: 'Requires licensed NSE/BSE real-time vendor redistribution agreement before enabling live Indian quotes.',
    },
    {
      providerId: 'us-equities-adapter',
      name: 'US Equities Provider Adapter (AlphaVantage / Finnhub)',
      assetCoverage: 'NYSE, NASDAQ Equities & ETFs',
      dataMode: hasAlphaVantage || hasFinnhub ? 'DELAYED_PUBLIC' : 'SIMULATED_RESEARCH',
      licenseStatus: hasAlphaVantage || hasFinnhub ? 'ACTIVE_SIMULATED_REFERENCE' : 'UNCONFIGURED_REQUIRES_KEY',
      freshnessSeconds: hasAlphaVantage || hasFinnhub ? 60 : 999999,
      liveExecutionAllowed: false,
      note: hasAlphaVantage || hasFinnhub
        ? 'API key detected in server environment; live brokerage execution still requires licensed real-time quote agreement.'
        : 'Configure ALPHAVANTAGE_API_KEY or FINNHUB_API_KEY in server secrets for external delayed quotes.',
    },
    {
      providerId: 'gemini-search-grounding',
      name: 'TITAN AI Brain (Gemini 4 Hydrogen + Web Grounding)',
      assetCoverage: 'Public News, Macro Releases, Filings & Research Synthesis',
      dataMode: hasGemini ? 'DELAYED_PUBLIC' : 'SIMULATED_RESEARCH',
      licenseStatus: hasGemini ? 'ACTIVE_SIMULATED_REFERENCE' : 'UNCONFIGURED_REQUIRES_KEY',
      freshnessSeconds: hasGemini ? 5 : 999999,
      liveExecutionAllowed: false,
      note: hasGemini
        ? 'Server-side Gemini 4 Hydrogen active with Google Search grounding for citation-backed news & macro intelligence.'
        : 'GEMINI_API_KEY not detected in server environment.',
    },
  ];
}

export function evaluateInstrumentSession(
  timezone: string,
  openLocal: string,
  closeLocal: string,
  holidays: string[],
  assetClass?: AssetClass,
  now = new Date()
): { isOpenNow: boolean; nextSessionNote: string } {
  if (assetClass === 'DIGITAL_ASSET' && timezone === 'UTC') {
    const utcTime = now.toISOString().slice(11, 16);
    return {
      isOpenNow: true,
      nextSessionNote: `24/7 Digital Asset Market (${utcTime} UTC)`,
    };
  }
  return evaluateExchangeSession(timezone, openLocal, closeLocal, holidays, now);
}

function evaluateExchangeSession(
  timezone: string,
  openLocal: string,
  closeLocal: string,
  holidays: string[],
  now = new Date()
): { isOpenNow: boolean; nextSessionNote: string } {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      weekday: 'short',
    });
    const parts = Object.fromEntries(formatter.formatToParts(now).map((p) => [p.type, p.value]));
    const localDate = `${parts.year}-${parts.month}-${parts.day}`;
    const localTime = `${parts.hour}:${parts.minute}`;
    const weekday = parts.weekday;

    if (timezone === 'UTC' && openLocal === '00:00' && closeLocal === '23:59') {
      const isWeekend = weekday === 'Sat' || weekday === 'Sun';
      return {
        isOpenNow: !isWeekend,
        nextSessionNote: isWeekend ? 'OTC FX/Commodity weekend pause (Crypto 24/7)' : `24H OTC Active (${localTime} UTC)`,
      };
    }

    if (weekday === 'Sat' || weekday === 'Sun') {
      return { isOpenNow: false, nextSessionNote: `Weekend Closure (${weekday} ${localTime})` };
    }
    if (holidays.includes(localDate)) {
      return { isOpenNow: false, nextSessionNote: `Exchange Holiday (${localDate})` };
    }

    const open = localTime >= openLocal && localTime <= closeLocal;
    return {
      isOpenNow: open,
      nextSessionNote: open
        ? `Session Open (${localTime} local, closes ${closeLocal})`
        : `Session Closed (${localTime} local, opens ${openLocal})`,
    };
  } catch {
    return { isOpenNow: false, nextSessionNote: `Hours ${openLocal}–${closeLocal} ${timezone}` };
  }
}

export function listExchanges(db: Database.Database): ExchangeInfo[] {
  const rows = db.prepare('SELECT * FROM exchanges ORDER BY tier ASC, code ASC').all() as Array<Record<string, unknown>>;
  return rows.map((r) => {
    const holidays = JSON.parse(String(r.holidays_json || '[]')) as string[];
    const session = evaluateExchangeSession(
      String(r.timezone),
      String(r.open_time_local),
      String(r.close_time_local),
      holidays
    );
    return {
      code: String(r.code),
      name: String(r.name),
      country: String(r.country),
      region: String(r.region),
      currency: String(r.currency),
      timezone: String(r.timezone),
      openTimeLocal: String(r.open_time_local),
      closeTimeLocal: String(r.close_time_local),
      tier: r.tier as 'PRIMARY' | 'EXPANSION',
      coverageStatus: r.coverage_status as 'ACTIVE_RESEARCH' | 'EXPANSION_READY',
      isOpenNow: session.isOpenNow,
      nextSessionNote: session.nextSessionNote,
      holidays,
    };
  });
}

function mapInstrumentRow(r: Record<string, unknown>): Instrument {
  const lastPrice = Number(r.last_price);
  const prevClose = Number(r.prev_close);
  const changePct = prevClose > 0 ? roundMoney(((lastPrice - prevClose) / prevClose) * 100, 2) : 0;
  const asOfUtc = String(r.as_of_utc);
  const freshnessSeconds = Math.max(0, Math.round((Date.now() - new Date(asOfUtc).getTime()) / 1000));

  return {
    id: String(r.id),
    symbol: String(r.symbol),
    canonicalName: String(r.canonical_name),
    exchangeCode: String(r.exchange_code),
    assetClass: r.asset_class as AssetClass,
    subClass: String(r.sub_class),
    sector: String(r.sector),
    currency: String(r.currency),
    country: String(r.country),
    isin: r.isin ? String(r.isin) : null,
    lotSize: Number(r.lot_size),
    tickSize: Number(r.tick_size),
    lastPrice,
    prevClose,
    changePct,
    dayHigh: Number(r.day_high),
    dayLow: Number(r.day_low),
    volume20dAvg: Number(r.volume_20d_avg),
    marketCapUsdBn: r.market_cap_usd_bn !== null ? Number(r.market_cap_usd_bn) : null,
    dataMode: r.data_mode as DataMode,
    providerId: String(r.provider_id),
    asOfUtc,
    freshnessSeconds,
    metadata: JSON.parse(String(r.metadata_json || '{}')) as Record<string, unknown>,
  };
}

export function listInstruments(
  db: Database.Database,
  filters?: { assetClass?: string; exchange?: string; search?: string; currency?: string }
): Instrument[] {
  const clauses: string[] = [];
  const params: unknown[] = [];

  if (filters?.assetClass && filters.assetClass !== 'ALL') {
    clauses.push('asset_class = ?');
    params.push(filters.assetClass);
  }
  if (filters?.exchange && filters.exchange !== 'ALL') {
    clauses.push('exchange_code = ?');
    params.push(filters.exchange);
  }
  if (filters?.currency && filters.currency !== 'ALL') {
    clauses.push('currency = ?');
    params.push(filters.currency);
  }
  if (filters?.search && filters.search.trim().length > 0) {
    clauses.push('(UPPER(symbol) LIKE ? OR UPPER(canonical_name) LIKE ? OR UPPER(sector) LIKE ?)');
    const pattern = `%${filters.search.trim().toUpperCase()}%`;
    params.push(pattern, pattern, pattern);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db
    .prepare(`SELECT * FROM instruments ${where} ORDER BY asset_class ASC, symbol ASC`)
    .all(...params) as Array<Record<string, unknown>>;

  return rows.map(mapInstrumentRow);
}

export function getInstrumentById(db: Database.Database, id: string): Instrument | null {
  const row = db.prepare('SELECT * FROM instruments WHERE id = ? OR UPPER(symbol) = UPPER(?)').get(id, id) as
    | Record<string, unknown>
    | undefined;
  return row ? mapInstrumentRow(row) : null;
}

/**
 * Point-in-time historical OHLCV query — strictly prevents look-ahead bias by filtering available_at_utc <= asOfUtc.
 */
export function getOhlcvPointInTime(
  db: Database.Database,
  instrumentId: string,
  options?: { asOfDate?: string; limit?: number }
): OhlcvBar[] {
  const limit = Math.min(500, Math.max(10, options?.limit ?? 180));
  let rows: Array<Record<string, unknown>>;

  if (options?.asOfDate) {
    const cutoffIso = `${options.asOfDate}T23:59:59.999Z`;
    rows = db
      .prepare(`
        SELECT bar_date, open, high, low, close, volume, available_at_utc, data_mode
        FROM ohlcv_bars
        WHERE instrument_id = ? AND bar_date <= ? AND available_at_utc <= ?
        ORDER BY bar_date ASC
      `)
      .all(instrumentId, options.asOfDate, cutoffIso) as Array<Record<string, unknown>>;
  } else {
    rows = db
      .prepare(`
        SELECT bar_date, open, high, low, close, volume, available_at_utc, data_mode
        FROM ohlcv_bars
        WHERE instrument_id = ?
        ORDER BY bar_date ASC
      `)
      .all(instrumentId) as Array<Record<string, unknown>>;
  }

  const sliced = rows.slice(-limit);
  return sliced.map((r) => ({
    barDate: String(r.bar_date),
    open: Number(r.open),
    high: Number(r.high),
    low: Number(r.low),
    close: Number(r.close),
    volume: Number(r.volume),
    availableAt: String(r.available_at_utc),
    dataMode: r.data_mode as DataMode,
  }));
}

export function getFundamentalsPointInTime(
  db: Database.Database,
  instrumentId: string,
  asOfUtc?: string
): FundamentalSnapshot | null {
  const cutoff = asOfUtc ?? new Date().toISOString();
  const r = db
    .prepare(`
      SELECT * FROM fundamentals
      WHERE instrument_id = ? AND available_at_utc <= ?
      ORDER BY period_end DESC
      LIMIT 1
    `)
    .get(instrumentId, cutoff) as Record<string, unknown> | undefined;

  if (!r) return null;
  return {
    periodEnd: String(r.period_end),
    availableAt: String(r.available_at_utc),
    revenueBn: r.revenue_bn !== null ? Number(r.revenue_bn) : null,
    netIncomeBn: r.net_income_bn !== null ? Number(r.net_income_bn) : null,
    eps: r.eps !== null ? Number(r.eps) : null,
    peRatio: r.pe_ratio !== null ? Number(r.pe_ratio) : null,
    pbRatio: r.pb_ratio !== null ? Number(r.pb_ratio) : null,
    evEbitda: r.ev_ebitda !== null ? Number(r.ev_ebitda) : null,
    roePct: r.roe_pct !== null ? Number(r.roe_pct) : null,
    debtToEquity: r.debt_to_equity !== null ? Number(r.debt_to_equity) : null,
    dividendYieldPct: r.dividend_yield_pct !== null ? Number(r.dividend_yield_pct) : null,
    freeCashFlowBn: r.free_cash_flow_bn !== null ? Number(r.free_cash_flow_bn) : null,
    creditRating: r.credit_rating ? String(r.credit_rating) : null,
    expenseRatioPct: r.expense_ratio_pct !== null ? Number(r.expense_ratio_pct) : null,
    aumBn: r.aum_bn !== null ? Number(r.aum_bn) : null,
    trackingErrorPct: r.tracking_error_pct !== null ? Number(r.tracking_error_pct) : null,
    provenance: String(r.provenance),
  };
}

export function getCorporateActions(db: Database.Database, instrumentId?: string): CorporateAction[] {
  const rows = instrumentId
    ? (db.prepare('SELECT * FROM corporate_actions WHERE instrument_id = ? ORDER BY ex_date DESC').all(instrumentId) as Array<Record<string, unknown>>)
    : (db.prepare('SELECT * FROM corporate_actions ORDER BY ex_date DESC').all() as Array<Record<string, unknown>>);

  return rows.map((r) => ({
    id: String(r.id),
    instrumentId: String(r.instrument_id),
    actionType: r.action_type as CorporateAction['actionType'],
    exDate: String(r.ex_date),
    description: String(r.description),
    value: r.value !== null ? Number(r.value) : null,
    currency: String(r.currency),
    source: String(r.source),
    publishedAtUtc: String(r.published_at_utc),
  }));
}
