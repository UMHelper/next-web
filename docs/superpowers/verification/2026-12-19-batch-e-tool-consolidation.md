# Batch E4: tool consolidation (deferred)

## Evidence reviewed

- Production `assistant_usage_events` (18–19 Dec): median **1** tool call per completed run; `tool_names` column **not** deployed on production yet.
- Audit / discovery eval traces under `.eval-results/assistant/`: `count_courses` appears in scenario JSON, but almost always alongside `search_catalog` on fan-out turns—not as a substitute for `totalCount`.
- Holdout fixtures (`tests/fixtures/assistant-golden-questions.ts`) still include explicit `count_courses` and `count_reviews` cases.

## Decision

**No tool removal in Batch E.** E1–E3 hygiene targets the fixed prefix and repeated payloads without changing the 16-tool surface.

## Next experiment (when `tool_names` is live)

1. Measure share of runs calling `count_courses` / `count_reviews` vs `search_catalog` / discovery `reviewCount`.
2. Arm: hide `count_*` tools behind a flag; rerun golden + audit replay.
3. Ship removal only if those scenarios stay green and call counts do not shift to extra `search_catalog` pages.