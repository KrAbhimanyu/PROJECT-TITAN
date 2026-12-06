# PROJECT TITAN — Production Operations & Reliability Runbook

## 1. Observability & Health Monitoring
- **Health Endpoint:** `GET /api/v1/health` reports service uptime, SQLite/PostgreSQL database status, applied migration version, Gemini AI availability, and active data providers.
- **Structured Request Tracing:** Every HTTP request receives a UUID `X-Request-Id` header propagated into JSON responses and `audit_logs`.
- **Provider Health & Incident Registry:** Tracked persistently in `incidents` and surfaced in the Operations & Governance workspace.

## 2. Failure Mode Playbooks
- **Market Data Provider Outage / Stale Feed:** Provider marks status `DEGRADED`/`SIMULATED_RESEARCH`, banners surface stale timestamps in Web & Android, and Risk Guardian fails closed on live execution.
- **LLM Provider Outage (`GEMINI_API_KEY` missing or upstream 5xx/429):** `/api/v1/ai/*` returns explicit HTTP status and error code without fabricating AI consensus or silent fallbacks; deterministic analytics, quant lab, risk guardian, and portfolio workspaces remain 100% operational.
- **Broker Timeout After Order Submission:** Execution service NEVER assumes failure or auto-retries on timeout; order transitions to `RECONCILIATION_REQUIRED` until broker state is reconciled via `idempotencyKey`.
- **Backup & Restore:** SQLite WAL database (`data/titan.db`) supports online atomic snapshots (`VACUUM INTO`), while PostgreSQL production runs point-in-time WAL archiving with encrypted backups.
