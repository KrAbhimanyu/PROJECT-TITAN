# PROJECT TITAN — Multi-Agent AI Governance Specification

## 1. Governed 20-Agent Architecture
PROJECT TITAN defines 20 specialized, versioned agents with strict read/write scopes:
1. Market Regime Agent (`v1.2`)
2. Technical Analysis Agent (`v1.2`)
3. Fundamental Analysis Agent (`v1.2`)
4. News Intelligence Agent (`v1.2` — Search Grounded)
5. Macro Intelligence Agent (`v1.2` — Search Grounded)
6. Institutional Disclosure Agent (`v1.1`)
7. Quantitative Research Agent (`v1.2`)
8. Prediction Agent (`v1.1`)
9. Anomaly Detection Agent (`v1.1`)
10. Strategy Research Agent (`v1.1`)
11. Portfolio Intelligence Agent (`v1.2`)
12. Independent Risk Guardian (`v2.0-DETERMINISTIC` — non-LLM hard veto authority)
13. Memory Agent (`v1.1`)
14. Knowledge Graph Agent (`v1.1`)
15. Evidence Verification Agent (`v1.2`)
16. Model Governance Agent (`v1.1`)
17. Decision Orchestrator (`v1.2`)
18. Financial Planning Agent (`v1.1`)
19. Tax Intelligence Agent (`v1.1`)
20. Financial Document Agent (`v1.1`)

## 2. Multi-Agent Debate & Confidence Decomposition
No single LLM score is treated as truth, and agent confidences are never blindly averaged. Every orchestrated research run decomposes uncertainty across 8 explicit dimensions:
- `predictedProbability`
- `historicalCalibration`
- `dataQualityScore`
- `evidenceCompleteness`
- `modelUncertainty`
- `agentDisagreementIndex`
- `strategyValidity`
- `executionRisk`

## 3. Permissible Research Statuses
`BUY SETUP` | `SELL/EXIT SETUP` | `WAIT` | `AVOID` | `EXPIRED` | `INSUFFICIENT EVIDENCE`.  
When supporting evidence is thin, data is stale, or Risk Guardian flags a hard limit breach, the orchestrator downgrades output to `INSUFFICIENT EVIDENCE` or `AVOID`.
