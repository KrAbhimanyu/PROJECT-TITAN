# PROJECT TITAN — Milestone 13: Institutional Research Intelligence & Versioned Reports

**Date:** 2026-04-06  
**Code Modules:**  
- `src/server/services/researchIntelligence.ts`  
- `src/client/components/Milestone13Workspaces.tsx` (`InstitutionalResearchWorkspace`)  
- Database Table: `research_reports` (SQLite Migration 004 / PostgreSQL Migration 003 / Drizzle ORM)

---

## 1. Company Intelligence Dossier (`GET /api/v1/research/company/:id`)

Every numeric figure in the dossier is returned as a `ProvenancedFigure` carrying:
- `value`, `unit`, `currency`, `period`, `source`, `publishedAtUtc`, `dataTimestampUtc`, `figureType` (`REPORTED` | `ESTIMATED` | `DERIVED` | `UNAVAILABLE`), and optional `note`.

Sections included:
1. Business Overview & Canonical Identity (MIC, exchange, currency, contract specs).
2. Revenue Model & Sector Drivers.
3. Growth & Profitability (Revenue, Net Income, derived Net Profit Margin, EPS, ROE; YoY multi-year growth explicitly marked `UNAVAILABLE` until licensed multi-year filings are connected).
4. Cash Flow Quality (FCF, derived FCF/Net Income conversion, Dividend Yield).
5. Balance Sheet & Liquidity (Debt/Equity, Credit Rating, 20D ADV & Turnover; granular XBRL ratios explicitly marked `UNAVAILABLE`).
6. Valuation Metrics (P/E, P/B, EV/EBITDA, derived Earnings Yield, estimated Market Cap USD Bn).
7. Peer Comparison (same sector/asset class peers with valuation & volatility comparisons).
8. Governance & Ownership Disclosures (explicitly `UNAVAILABLE` — never fabricated).
9. Earnings / Economic Calendar & Corporate Actions.
10. Macro & Sector Knowledge Graph Exposure.
11. Data Quality Audit, Key Risks, and Explicit Missing Information.

---

## 2. Versioned Multi-Agent Research Reports

- **Reuse of Existing 20-Agent Architecture:** Report generation executes existing evaluated specialist executors (`agent-06` Institutional Disclosure, `agent-08` Prediction, `agent-13` Memory, `agent-16` Model Governance) and supports optional live Gemini multi-agent enrichment without adding duplicate agents.
- **Auto-Incrementing Versioning:** `POST /api/v1/research/reports` persists structured reports in `research_reports` with incrementing `version` per `instrument_id` and records `RESEARCH_REPORT_SAVED` in immutable `audit_logs`.
- **Report Comparison:** `GET /api/v1/research/reports/compare?baseId=&compareId=` computes classification changes, snapshot price delta, confidence delta, and added/resolved risks.
- **Export:** `GET /api/v1/research/reports/:id/export?format=markdown|json` exports institutional Markdown or structured JSON with non-advisory disclaimers.

---

## 3. Enhanced Opportunity & Risk Radar (`GET /api/v1/research/radar`)

Evaluates all instruments across data quality, liquidity score, annualized volatility, RSI/trend regime, valuation, ROE, leverage, and country event count, assigning strictly non-advisory research labels:
- `BUY SETUP FOR RESEARCH`
- `WATCH`
- `WAIT`
- `AVOID`
- `INSUFFICIENT EVIDENCE`
