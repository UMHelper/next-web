# Batch E baseline (working tree)

Recorded before Batch E hygiene (E1–E3) on `release/dev-to-main`.

## Production (read-only, 193 completed runs, 18–19 Dec 2025 Macau)

| Metric | Value |
|--------|-------|
| Input tokens / completed run p50 / p90 | 25,323 / 45,754 |
| One-step input p50 / min / max | 11,818 / 11,424 / 14,862 |
| Cached input share | ~71% |
| Steps p50 / tool calls p50 | 2 / 1 |

`tool_names` column not present on production at baseline time (PostgREST 42703).

## Static prefix (chars, pre–Batch E)

| Component | Chars |
|-----------|-------|
| `ASSISTANT_PROMPT` | 16,026 (test budget 15,792) |
| Server tool descriptions (13) | ~9,720 |
| Server tool JSON schemas (13) | ~12,974 |
| Frontend navigate + filter descriptions | ~946 |
| Context description labels (aggregate) | ~3,383 |
| `modelText()` aggregate | ~42,157 |

## Measurement env

Apply migrations `20261220_assistant_product_telemetry.sql`, `20261221_assistant_run_context_telemetry.sql`, and Batch B `tool_names` / `tool_outcomes` columns on the environment used for eval replays so tool mix is attributable.

## Regression gates

- `tests/assistant/batch-e-baseline.test.ts` — static sizes after E1–E3
- Audit scenario replay: `evals/assistant/audit-scenarios-replay.eval.ts`
- Assistant unit suites: agent, discovery-contract, discovery, presentation, tools, product-telemetry