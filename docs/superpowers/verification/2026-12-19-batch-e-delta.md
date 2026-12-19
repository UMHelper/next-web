# Batch E measured delta (working tree)

Compared to pre–Batch E baseline in `2026-12-19-batch-e-baseline.md`.

| Metric | Pre | Post (tests) |
|--------|-----|----------------|
| `ASSISTANT_PROMPT` chars | 16,026 | 16,380 (budget 16,400) |
| Server tool description chars | ~9,720 | 7,966 |
| `modelText()` aggregate | ~42,157 | 40,757 (−1,400 chars) |
| Product telemetry in model context | yes (`useAgentContext`) | no (run header + agent strip) |
| Client conflict verification context | sent (stripped server-side) | not sent |
| `ratingScale` on get_course / instructor / discovery | every call | prompt only |
| Discovery standing notes | 6 every success | conditional |

Tool consolidation: deferred (`2026-12-19-batch-e-tool-consolidation.md`).

Quality gates: assistant agent, discovery-contract, discovery, presentation, tools, academic-facts, product-telemetry, batch-e-baseline vitest suites.