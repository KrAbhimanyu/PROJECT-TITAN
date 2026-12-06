# PROJECT TITAN — System Architecture

## 1. Modular Monolith Topology
PROJECT TITAN uses a clean, domain-partitioned modular monolith served from a single Express + Vite Node.js runtime (`server.ts`, port 3000) to guarantee deterministic contract consistency between the Responsive Web SPA (`src/client/*`) and the Native Android Kotlin Client (`android/`).

```
+-----------------------------------------------------------------------+
|  Web Client (React 19 + TS + Tailwind v4)  |  Android (Kotlin/Compose)|
+-----------------------------+-----------------------------------------+
                              | HTTPS / JSON (/api/v1/*) + Request-ID
+-----------------------------v-----------------------------------------+
|  API Gateway & Middleware Layer (server.ts)                           |
|  - Request ID & Structured Audit Logging                              |
|  - Rate Limiter & Input Validation (Zod)                              |
|  - Auth & RBAC Middleware (Scrypt + Bearer Session Verification)      |
|  - Prompt-Injection Sanitization Boundary                             |
+-----+---------------+----------------+----------------+---------------+
      |               |                |                |
+-----v------+  +-----v-------+  +-----v-------+  +-----v-------------+
| Market     |  | Deterministic| | Independent |  | TITAN AI Brain    |
| Data &     |  | Finance &    | | Risk        |  | (Server-Side      |
| Calendar   |  | Quant Engine | | Guardian    |  | @google/genai +   |
| Providers  |  | (Shared TS)  | | (Isolated)  |  | Search Grounding) |
+-----+------+  +-----+-------+  +-----+-------+  +-----+-------------+
      |               |                |                |
+-----v---------------v----------------v----------------v---------------+
|  Relational Persistence Layer (SQLite WAL / PostgreSQL 16 Parity)     |
|  - Versioned SQL Migrations (.up / .down)                             |
|  - Point-in-Time Historical OHLCV, Fundamentals, Corporate Actions    |
|  - Immutable Audit Logs, Risk Decisions, Paper Fills, Tax Lots        |
+-----------------------------------------------------------------------+
```

## 2. Stack Selection & Upgrade Path
- **Current Verified Runtime:** Express 4.21 + TypeScript (`tsx`) + `better-sqlite3` (ACID, foreign keys enabled, WAL journal mode) + `@google/genai` (`gemini-4-hydrogen`) + Vite 8 React 19 SPA.
- **Enterprise Scale-Out Path:** All SQL migrations are written in standard ANSI SQL with a documented PostgreSQL 16 DDL equivalent (`docs/architecture/DATABASE_ERD.md`). Read-heavy market snapshots can move behind Redis; background quant tournaments and broker reconciliation workers can scale out to dedicated worker processes without modifying `/api/v1/*` contracts.

## 3. Non-Bypassable Execution Boundary
Every order workflow (paper or broker) routes strictly through:
`OrderRequest -> Session & Data Freshness Check -> Deterministic Fee/Exposure Engine -> Independent Risk Guardian -> Cryptographic Exact-Order Approval -> Adapter Execution -> Immutable Audit Log`.
No route in `/api/v1/ai/*` holds write permissions to `risk_rules`, `paper_orders`, or `broker_connections`.
