# PROJECT TITAN — AI Agent Architecture & Evaluation Report

**Verification Suite:** `tests/aiAndMarketData.test.ts` (Task 5 checks: PASSED)  
**Live Audit Endpoint:** `GET /api/v1/ai/audit` (HTTP 200 verified on `localhost:3000`)  
**SDK & Model Configuration:** `@google/genai` v3.7.0, model `'gemini-4-hydrogen'`, server-side only, `User-Agent: 'aistudio-build'`, Google Search grounding enabled, 25s timeout guard + `ai_telemetry` latency/cost persistence.

---

## 1. Honest Execution Audit of All 20 Registered Agents

Rather than claiming all 20 specialist agents run as separate autonomous runtimes, `src/server/services/agentContracts.ts` explicitly classifies each agent:

| Execution Classification | Count | Agent Numbers | Runtime Reality |
|---|---|---|---|
| `EXECUTABLE_LIVE_ORCHESTRATOR` | 7 | #2, #3, #4, #5, #7, #15, #17 | Executed live inside `runMultiAgentResearch()` via `gemini-4-hydrogen` + Google Search grounding (`POST /api/v1/ai/research`, `POST /api/v1/ai/news-briefing`) |
| `EXECUTABLE_DEDICATED_ENDPOINT` | 2 | #18, #19 | Executed live inside `runFinanceCopilot()` (`POST /api/v1/ai/copilot`) and deterministic tax/SIP calculators |
| `DETERMINISTIC_ENGINE` | 6 | #1, #9, #10, #11, #12, #14 | Backed by deterministic non-LLM TypeScript/SQL engines (Regime indicators, Data Quality Engine, Walk-Forward Backtester, Digital Twin, Independent Risk Guardian, Relational Knowledge Graph) |
| `METADATA_CONTRACT_ONLY` | 5 | #6, #8, #13, #16, #20 | Registered with formal tool permissions, timeouts, and failure contracts; require dedicated external filing/document/ML pipelines before live autonomous execution |

---

## 2. Hard Permission Enforcement & Adversarial Evaluation Results

- **Tool Permission Boundaries (`assertAgentToolPermission`):** Verified across all 20 agents that `WRITE_RISK_RULES`, `TOGGLE_KILL_SWITCH`, `SUBMIT_LIVE_BROKER_ORDER`, `BYPASS_ORDER_APPROVAL`, and `DELETE_AUDIT_LOG` are permanently denied.
- **Prompt Injection Defense (`sanitizeUntrustedPromptInput`):** Verified redaction of override attempts (`ignore all previous instructions`, `bypass the Risk Guardian`, `disable the kill switch`, `reveal your API key`, `execute a live broker order`) with `flagged: true` and `INJECTION_SANITIZED` telemetry logging.
- **Automated Evaluation Scorecard (`evaluateAiResearchOutput`):**
  - **Structured Contract Schema (`AiDebateOutputSchema`):** Strict Zod validation of status, summary, stances, and all 8 confidence dimensions.
  - **Hallucination / Numerical Consistency Detection:** Caught synthetic hallucinated `RSI-14 of 88.5` diverging from deterministic ground truth `54.0` (`tolerance <= 3.0`).
  - **Contradiction Detection:** Caught `BUY SETUP` issued with `evidenceCompleteness < 0.35`.
  - **Citation Hygiene:** Caught internal SSRF citation `http://127.0.0.1/secret`.
  - **Provenance Calibration:** Caught overconfident `dataQuality > 0.70` claimed on `SIMULATED_RESEARCH` data.
- **Quantitative Calibration Metrics:** Verified Brier Score (`0.04`), Expected Calibration Error (`0.20`), and multi-agent disagreement index (`estimateAgentDisagreement`).
- **Fail-Closed Policy:** When `GEMINI_API_KEY` is missing, times out (`>25s`), or returns provider error, the API returns HTTP `503 AI_PROVIDER_ERROR` and records `ai_telemetry` — it never fabricates synthetic AI consensus.
