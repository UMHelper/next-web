# Batch E final verification

**Date:** 2026-12-19  
**Branch:** `release/dev-to-main` (working tree; Batches A–E uncommitted)  
**Verifier:** automated + manual review of live audit replay

## Executive summary

Batch E **meaningfully shrinks the static model contract** (~1,400 chars in `modelText()`, ~1,750 chars in server tool descriptions, shorter discovery/present payloads) and **lowers the measured one-step input floor** to **11,603 tokens** (≈215 below production p50 11,818; ≈236 below r1 11,839) with **~98.2% of that step cached** (211 uncached tokens).

**Multi-step token totals are dominated by tool-path and model variance**, not prefix hygiene alone. Same-step comparisons vs the prior post-E replay (`batch-e-verify`) average **+613 input tokens/turn** (13 turns); vs pre–A/C r1 same-step turns average **−1,220** (9 turns). Do **not** treat aggregate multi-step deltas as a Batch E efficiency win or loss.

**Academic quality** on the 12-scenario / 18-turn real-data replay is **good** on identity, ratings honesty, timetable facts, and scope decline. **Residual watch:** `multi-ordinal` has no list to ordinally follow (complete no-match — correct constraint outcome); turn 2 showed **6 model steps** (discovery fan-out) — monitor, not introduced by static prefix changes alone.

**Production readiness:** **Ready with residual risks** (telemetry header timing/correctness for analytics only; full-repo test env flakes; no production `tool_names` yet; 16-tool surface unchanged).

---

## 1. Deterministic gates

| Gate | Result | Notes |
|------|--------|--------|
| `npx tsc --noEmit` | **Pass** | exit 0 |
| `npm run lint` | **Pass** | exit 0 |
| `npm test` (full) | **Fail** | 39 failed / 2790 passed — mostly Supabase/preview-env (`preview_readonly`, RPC mocks, custom fetch); **not specific to Batch E** |
| Batch E static | **Pass** | `batch-e-baseline.test.ts`, `batch-e-payload-measure.test.ts` |
| Core assistant (agent, discovery, presentation, tools, contract) | **Pass** | run in implementation verification |

### Static prefix and payloads (post–E)

From `batch-e-payload-measure.test.ts` (2026-12-19):

| Measure | Pre–E baseline | Post–E |
|---------|----------------|--------|
| `ASSISTANT_PROMPT` | 16,026 | **16,380** (budget 16,400) |
| Server tool descriptions | ~9,720 | **7,966** |
| `modelText()` | ~42,157 | **40,757** (−1,400 chars) |
| `discover_course_candidates` description | ~2,280 | **787** |
| `PRESENT_RECEIPT_NOTE` | ~710 | **244** |
| Discovery JSON (fixture CISC run) | (larger w/ `ratingScale` + 6 notes) | **1,507** chars, **no `ratingScale`**, **2** standing notes |
| Present receipt JSON | — | **366** chars |

**Interpretation:** Character savings are real and align with E1–E3. Prompt chars rose slightly because discovery policy moved from tool copy into the prompt; net static prefix still shrank via descriptions and payloads.

---

## 2. Live measurement (real model + preview data)

### Harness

- Full replay: `AUDIT_LABEL=batch-e-final` → [`.eval-results/audit-scenarios-batch-e-final.json`](../../.eval-results/audit-scenarios-batch-e-final.json) (18 turns, 12 scenarios, **no errors**).
- Instrumentation added: per-turn `cachedInputTokens`, `uncachedInputTokens`, `stepMetrics[]` in [`.eval-results/audit-2026-12-19/scenarios.eval.ts`](../../.eval-results/audit-2026-12-19/scenarios.eval.ts).
- Cache probe: [`.eval-results/batch-e-final/cache-measure.json`](../../.eval-results/batch-e-final/cache-measure.json) (`AUDIT_CACHE_PROBE=1`).
- Identity: `COURSE_IDENTITY_REAL_DATA=1` → **pass** ([`evals/assistant/course-identity-real-data.eval.ts`](../../evals/assistant/course-identity-real-data.eval.ts)).

### One-step floor (timetable-yue turn 0)

| Source | Input tokens | Cached | Uncached | Latency |
|--------|--------------|--------|----------|---------|
| Production p50 (18–19 Dec) | 11,818 | ~71% aggregate | — | p50 3.1s |
| r1 replay | 11,839 | n/a in artifact | — | 808ms |
| batch-e-verify | 11,603 | n/a | — | 919ms |
| **batch-e-final** | **11,603** | **11,392 (98.2%)** | **211** | **855ms** |
| Cache probe cold/warm | 11,603 / 11,603 | 11,392 | 211 | 1776ms / 782ms |

**Conclusion:** Batch E aligns with a **~200-token reduction** on the prefix-dominated one-step turn vs production/r1. Cache share on this probe is **high**; uncached input is **211 tokens/step** — prefix edits affect the uncached slice, while most billed input remains cache-eligible. **Do not extrapolate** 98% cache to all multi-tool turns (later steps add uncached tool results).

### Multi-step tokens (caveats)

| Comparison | Matched turns | Same step count | Total input Δ | Avg Δ / same-step turn |
|------------|---------------|-----------------|---------------|-------------------------|
| final vs r1 | 18 | 9 | −44,645 | **−1,220** |
| final vs batch-e-verify | 18 | 13 | +29,654 | **+613** |

Largest swings correlate with **different step counts** (e.g. `multi-ordinal#2`: 6 steps vs 3 in verify; `mixed-easy-ge#0`: 2 vs 4). Those are **tool-routing / model choices**, not static prefix accounting.

### Latency

One-step samples: **855–1776ms** (cold vs warm probe). Multi-step turns: **~0.8–10s** depending on tools. Single-sample latency is **not** a reliable Batch E metric; no regression alarm on latency alone.

---

## 3. Quality gates (18-turn replay)

| Scenario | Assessment |
|----------|------------|
| **adddrop-ge-yue** | Discovery + reviews + propose path; no saved-without-approve language observed |
| **oldcode-cisc** | `codePrefix: CISC` discovery returns CSCI offerings; clash honesty; ratings named with review counts |
| **oldcode-hard** | CISC2005 → CSCI2005 + aka; difficulty framing uses 1 hard–5 easy; reviews read |
| **vague-major-zh** | Discovery + catalog; honest about incomplete review evidence; no fabricated prereqs |
| **pick-instructor** | Page referent ACCT1000; compares instructors with grade/difficulty tables; workload follow-up reads reviews |
| **multi-ordinal** | Turn 0: **complete no-match** for tight GE afternoon rules — honest, suggests relaxations (E2 no-match policy). Turn 1: no list → cannot answer “second one” (expected). Turn 2: **6 steps**, multiple discovery calls before refusing ambiguous add — **fan-out watch**, not a seat/saved-change violation |
| **timetable-yue** | Friday class from digest; preview on second turn |
| **prereq-grad** | Declines official prereqs / graduation credits; points to official systems |
| **swap-section** | Section clash check via tools |
| **mixed-easy-ge** | Discovery with preferences; tradeoff language in replay log |
| **appeal-email** | SI WEB registration; no seat data |
| **compare-two** | Side-by-side GEST1001/1004 with rating caveats |

**Batch A identity eval:** pass (CISC/CSCI alignment, discovery pool, instructor/review rows).

**Rating direction after removing `ratingScale` from tool JSON:** Replies still state difficulty scale direction in prose (`oldcode-hard`, `pick-instructor`, `compare-two`). Prompt still owns `ratingScale` semantics.

---

## 4. Telemetry metadata transport

| Check | Status |
|-------|--------|
| Product meta via `x-assistant-product-meta` only | **Pass** — parsed in [`app/api/copilotkit/[[...slug]]/route.ts`](../../app/api/copilotkit/[[...slug]]/route.ts), stored on `RunTelemetry` |
| Legacy `PRODUCT_TELEMETRY_CONTEXT_DESCRIPTION` in model context | **Stripped** in [`lib/assistant/agent.ts`](../../lib/assistant/agent.ts) |
| Client conflict verification context | **Removed**; server `summarizeConflictVerifications` |
| CopilotKit custom headers in LLM prompt | **No** — headers stop at Next route |
| Valid header → DB fields | **Tested** — `copilotkit.test.ts` |
| Missing / invalid header → null telemetry | **Tested** (added 2026-12-19) |
| Academic run without header | **Works** — header optional |

**Residual risks (analytics only, not model safety):**

1. **Stale turn meta:** `setTurnMeta()` in `AssistantChat.send()` then synchronous `runAgent()` may race CopilotKit `headers` `useEffect` — starter/entry `starterId` could be one turn late (documented in explore review).
2. **Forged headers:** Authenticated clients can mislabel `page_kind` / `entry_point`; does not affect model context.
3. **Parser leniency:** Non-string JSON fields become `other` / `unknown`; truncated to 32/32/48 chars.

No fix applied in verification (per plan: only if isolation or student-facing failure).

---

## 5. Architectural limitations (unchanged)

- **16-tool surface** and Generative UI / `present_response` ledger
- **200-char** squeeze on prior-turn tool results; side-channel contexts remain
- **Production `tool_names`** not deployed at Dec baseline; E4 consolidation **deferred**
- **Mixed A–E working tree** — r1 is not a pure pre–Batch E control
- Eval audit JSON truncates tool results to **600 chars** — fine for names, not payload-size proof

---

## 6. Artifacts

| Artifact | Path |
|----------|------|
| Pre–E baseline | [2026-12-19-batch-e-baseline.md](./2026-12-19-batch-e-baseline.md) |
| Post–E static delta | [2026-12-19-batch-e-delta.md](./2026-12-19-batch-e-delta.md) |
| Tool consolidation deferral | [2026-12-19-batch-e-tool-consolidation.md](./2026-12-19-batch-e-tool-consolidation.md) |
| Live replay | `.eval-results/audit-scenarios-batch-e-final.json` |
| Cache probe | `.eval-results/batch-e-final/cache-measure.json` |
| Replay log | `.eval-results/batch-e-final/audit-replay.log` |

---

## 7. Production readiness

| Verdict | **Ready with residual risks** |
|---------|-------------------------------|
| Ship Batch E hygiene (E1–E3)? | **Yes**, if merged with Batches A–C and migrations for `page_kind` / `tool_names` on measurement DB |
| Blockers | None observed on academic correctness or model isolation |
| Follow-ups | Deploy telemetry columns; monitor `multi-ordinal`-style fan-out in production tool mix; optional fix for turn-meta/header race for analytics accuracy; address unrelated `npm test` env failures in CI |

**No further optimizations** recommended from this verification pass.