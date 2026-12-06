# PROJECT TITAN — Global Regulatory & Compliance Readiness Matrix (Milestone 12)

**Date (UTC):** 2026-12-05  
**Disclaimer:** This engineering compliance readiness matrix maps technical controls to regulatory boundaries. **It is not legal advice.** External securities, privacy, tax, and exchange-licensing counsel must review and approve each jurisdiction prior to commercial launch.

---

## 1. Five-Tier Product Activity Boundary Classification

PROJECT TITAN strictly enforces architectural boundaries separating five distinct regulatory tiers:

| Tier | Activity Classification | Current Platform Capability | Technical Guardrails Implemented | External Regulatory / Legal Prerequisite |
| --- | --- | --- | --- | --- |
| **1** | **Educational Information** | Active (`VERIFIED`) | Deterministic calculators (SIP, YTM, Black-Scholes, FX CIP), glossary & methodology notes | Standard educational disclaimer review |
| **2** | **General Financial Research & Analytics** | Active — Simulated/Delayed Research Only (`VERIFIED`) | Explicit `SIMULATED_RESEARCH` / `DELAYED_PUBLIC` provenance tags, bull/bear adversarial debate, citation URLs, `WAIT`/`AVOID`/`INSUFFICIENT EVIDENCE` outputs | Licensed market data redistribution agreements before displaying real-time/delayed exchange quotes commercially |
| **3** | **Personalized Investment Recommendations** | **DISABLED / NOT APPROVED** (`NOT_APPROVED_FOR_PRODUCTION`) | AI prompts & UI avoid personalized buy/sell fiduciary instructions; behavioural risk detector is purely retrospective self-journal reflection | Requires formal Investment Adviser registration (SEBI IA / SEC RIA / FCA / MAS) & suitability KYC engine |
| **4** | **Regulated Advisory / Fund Distribution** | **NOT IMPLEMENTED** (`NOT_IMPLEMENTED`) | No mutual fund/ETF distribution commissions, ARN/EUIN handling, or fiduciary portfolio discretion | External licensing (SEBI IA/MFD, SEC RIA, FINRA, MiFID II) + compliance officer oversight |
| **5** | **Live Broker Order Execution** | **HARD-LOCKED / BLOCKED** (`NOT_APPROVED_FOR_PRODUCTION`) | Deterministic Risk Guardian rejects `LIVE_BROKER` across Web, Backend, and Android; paper trading (`PAPER_SIMULATED`) only | Licensed exchange data feed + regulated broker OAuth/API partnership + legal sign-off + exchange algo-order approval where applicable |

---

## 2. Jurisdictional Regulatory Readiness Matrix

### A. India (Primary Market — NSE / BSE)
| Domain | Governing Framework | Current Technical Readiness | Required External Approvals & Gaps |
| --- | --- | --- | --- |
| **Research & Advisory** | SEBI (Research Analysts) Regulations, 2014 & SEBI (Investment Advisers) Regulations, 2013 | Research outputs carry provenance, limitations, and bull/bear caveats; no automated advisory or assured returns | External SEBI legal review & RA/IA registration before offering paid recommendations to Indian residents |
| **Exchange Data & Broker Execution** | NSE / BSE Data Licensing & SEBI Algorithmic Trading Circulars | `LIVE_BROKER` deterministically locked; `nse-bse-official-vendor` explicitly tagged `UNCONFIGURED_REQUIRES_LICENSE` | Signed NSE/BSE authorized vendor redistribution agreement + SEBI-registered broker API approval |
| **Data Protection** | Digital Personal Data Protection (DPDP) Act, 2023 | Scrypt password hashing, tenant isolation (`portfolios_tenant_isolation` RLS), no client `localStorage` tokens, minimal PII | Formal Data Principal consent/erasure workflow, privacy notice, grievance officer, and data residency review |
| **Cross-Border Capital** | RBI / FEMA Liberalised Remittance Scheme (LRS) | Multi-currency reference conversion is analytical only; zero money movement or remittance processing | Legal review if ever integrating cross-border funding or US broker account opening |
| **Taxation** | Income-tax Act (STCG u/s 111A, LTCG u/s 112A, VDA 30% + 1% TDS u/s 115BBH/194S) | Verified FY 2024–25 & FY 2025–26 equity rules; FY 2026–27 explicitly fails closed (`BLOCKED_UNVERIFIED_RULE`) | Chartered Accountant sign-off before adding FY 2026–27 statutory tables or VDA tax-filing exports |

### B. United States (Primary Market — NYSE / NASDAQ)
| Domain | Governing Framework | Current Technical Readiness | Required External Approvals & Gaps |
| --- | --- | --- | --- |
| **Adviser vs Broker-Dealer Boundary** | SEC Investment Advisers Act of 1940 & Securities Exchange Act of 1934 (FINRA) | Non-custodial research and paper simulation only; live execution locked | Outside securities counsel opinion confirming Publisher's Exclusion boundaries vs RIA/BD registration |
| **Market Data Rights** | CTA/UTP SIP Plans, NASDAQ Basic, OPRA Options Feeds | Reference simulated dataset only; commercial display feeds marked `UNCONFIGURED_REQUIRES_LICENSE` | Signed market-data display & redistribution vendor contract (e.g., Polygon/IEX/Refinitiv/OPRA) |
| **Privacy & Consumer Protection** | CCPA / CPRA, FTC Endorsement & AI Truthfulness Guidelines | Explicit limitation disclosures, zero fabricated accuracy/returns claims, strict CORS/CSRF & token revocation | Formal Privacy Policy, "Do Not Sell/Share" disclosure, and data deletion SLA |
| **Taxation** | IRS Federal Capital Gains & Wash-Sale Rules | Tax lot tracking & 2025 reference estimates; `US_FEDERAL_2026` explicitly flagged `BLOCKED_UNVERIFIED_RULE` | CPA verification of final IRS Rev. Proc. inflation-adjusted brackets & wash-sale lot matching |

### C. Expansion Jurisdictions (Architecture Ready — Not Commercially Enabled)
| Region | Key Regulators | Technical Readiness | External Requirement Before Launch |
| --- | --- | --- | --- |
| **United Kingdom** | FCA (COBS / Financial Promotions Regime) | Exchange metadata (`LSE`), GBP currency & multi-asset engines ready | FCA Section 21 financial promotions approval & UK GDPR privacy compliance |
| **European Union** | ESMA / MiFID II, EU AI Act, GDPR | EUR currency, audit trail immutability, AI provenance & human-in-the-loop controls | Local MiFID II legal assessment, GDPR DPA/DPO setup, EU AI Act transparency filing |
| **UAE & Saudi Arabia** | DFSA / SCA / CMA | `DFM` exchange metadata & `AED` currency ready | Regional regulatory authorization & Arabic/localized disclosures |
| **Japan, Singapore, HK, Australia** | FSA, MAS, SFC, ASIC | `TSE`, `SGX`, `JPY`, `SGD` metadata & timezone foundations ready | Jurisdiction-specific market-data redistribution & licensing review |
