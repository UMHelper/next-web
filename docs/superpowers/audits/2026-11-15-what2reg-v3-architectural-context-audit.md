# What2Reg@UM — V3 Architectural Context & Implementation Reality Audit

**Audit date:** 2026-11-15
**Type:** Independent read-only discovery audit. No code, config, schema, branch, worktree, or specification was modified.
**Baseline examined:** branch `dev` @ `c28718d` (in sync with `origin/dev`)
**Method:** Git topology reconstruction, source reading, deterministic test execution, existing-artifact reconciliation, documentation treated as historical claim rather than truth.

---

## 0. How to read this document

### 0.1 Evidence labels

| Label | Meaning |
|---|---|
| **SOURCE** | Verified by reading current source at the cited path. |
| **TEST** | Verified by running a deterministic suite during this audit. |
| **GIT** | Verified by a Git command during this audit. |
| **DOC** | Stated in an existing spec/plan/verification document; treated as a claim, not proof. |
| **UNVERIFIED** | Could not be established here (typically browser, deployment, or live-model behaviour). |

### 0.2 What this audit did not do

No implementation, refactor, dependency change, migration, deployment, database access, browser session, live-model call, or Git mutation. One file was created: this report. No secrets, credentials, student records, or `.env` values are reproduced; environment variables are named only.

### 0.3 What is verified vs. not

- **High confidence:** Git topology, source-level behaviour, tool inventory, data model, deterministic test results, doc/code contradictions.
- **Medium:** product behaviour inferred from source plus historical eval artifacts (real model runs, but from 2026-10-26/28, not re-run).
- **None:** the live `umeh.top` deployment, authenticated browser rendering, mobile behaviour, production cost/usage, real review-body quality.

---

## 1. Executive summary

### 1.1 Verdict

What2Reg is in better shape than its own documentation implies in one respect and worse in another.

**Better:** the `dev` branch is now a genuine, coherent, internally consistent baseline. Every assistant feature branch from October has been merged into it. The deterministic suite is green at **293 files / 2,593 tests** (TEST). The read-only boundary, access control, quota accounting, and telemetry are real. The timetable planner has a sound local-first store with optimistic concurrency that V3 can build on directly.

**Worse:** `dev` is **201 commits ahead of `origin/main`** and `main` does not contain the V2 assistant's defining subsystems at all (GIT). `dev` fails its own CI typecheck (TEST). The V3 specification — the document under discussion — is **untracked and completely unimplemented**. And the V3 spec contains one instruction that would silently regress a bug the team already spent a milestone fixing.

### 1.2 The ten findings that matter most for the V3 discussion

1. **`dev` is the real baseline; `main` is a partial ancestor.** `origin/main` contains `check_plan_conflicts` but **not** `presentation.ts`, `discovery/`, `timetable-preview.ts`, `timetable-context.ts`, `course-referent.ts`, or `telemetry.ts` (GIT). Whatever is deployed at `umeh.top` either runs `main` — in which case students get a plain read-only catalog chatbot — or runs an untraceable build.
2. **The V3 spec's "remove `present_response`" instruction would break ordinal follow-ups.** Course ordinals ("the second option") currently resolve through `present_response` call arguments, not through discovery results. Deleting the tool without relocating that ordering source re-opens the exact P0 defect that `64d8b64` fixed. This is the single most important architectural trap in the current plan (§6.3).
3. **Discovery is far more built than its reputation.** ~2,400 lines: bounded candidate pools (150 courses / 600 topic-scan rows / 8,000 offer rows), confidence-shrunk ranking, hard-vs-soft constraints, mutual clash detection, review-term evidence, 12,000-char compaction. It is the most sophisticated part of the product.
4. **Generative UI is not cosmetic — it is load-bearing for reference resolution.** ~2,700 lines of ledger/renderer machinery decide what the student saw, and ordinals bind to those claims. V3 can simplify chat presentation, but not by merely deleting the ledger (§6.3).
5. **The weekend gap is a real data-model limit, not a UI omission.** `lib/timetable/schema.ts` accepts only `MON`–`FRI`, so Saturday/Sunday meetings are silently discarded on write. Discovery *surfaces* Saturday sections but marks them unsupported and blocks them from plans — so the assistant can describe a class the student can never add (§7.3).
6. **There are two competing definitions of "current term."** The catalogue/agent uses `app_config.current_year/sem` from the database; the planner UI uses `NEXT_PUBLIC_CURRENT_YEAR/SEM` build-time env. They agree today by coincidence (§7.2).
7. **There is no academic-context import at all.** No paste, no parser, no Study Plan handling. The historical `UM_Course_Timetable_Helper` had both a timetable paste and a Study Plan parser (§8.1). This is the largest genuinely-missing capability for both UM enrolment windows.
8. **The plan API already implements what V3's "Apply" needs.** `baseRevision` + revision increment + HTTP 409 on mismatch, plus one-section-per-course enforcement. V3's confirmation layer is much cheaper than the spec implies (§7.5).
9. **The assistant is unreachable below 1024px** by explicit design (`DesktopAssistantGate`). Any V3 idea that assumes students "plan on the go" collides with this.
10. **The model layer is now DeepSeek-only.** `@ai-sdk/deepseek` with DeepSeek-specific `providerOptions`; the earlier OpenRouter "swap a string" portability claim is dead (§6.6).

### 1.3 One paragraph a new engineer can act on

A signed-in student on a viewport ≥1024px, when the assistant is enabled for them, can chat with a read-only CopilotKit agent (DeepSeek Flash) that searches the catalogue, reads reviews and sections, runs constraint-based discovery on a bounded pool, checks whether one course clashes with their saved week, and previews a hypothetical week of up to three added sections as a diff — without saving. The timetable itself is a separate, conventional local-first planner: search a course, expand to sections, add (replacing same-course sections, never blocking clashes), see a Monday–Friday grid, sync to Postgres with revisions. The two systems meet through exactly one bridge: a JSON context digest the planner pushes into the model's prompt. V3's job is deciding what to add to that bridge.

---

## 2. Development status and Git baseline

### 2.1 Branch topology

| Ref | HEAD | Relationship to `dev` | Assessment |
|---|---|---|---|
| **`dev`** (= `origin/dev`) | `c28718d` | — | **Canonical baseline.** Contains all V2 work. |
| `origin/main` | `cbf0847` | 201 behind, 3 ahead | **Not the V2 product.** See §2.3. |
| `feat/assistant-v2-1-ux-refinement` | `2760617` | contained in `dev` | Fully merged; worktree redundant. |
| `feat/assistant-v2-3-5-b2-remediation` | `51e726f` | contained in `dev` | The "canonical V2" of the Oct 28 audit; now merged. |
| `feat/assistant-v2-3-5-d-admin-controls` | `ad5dd10` | contained in `dev` | Merged. |
| `feat/global-assistant-v1` / `-v2` | `f2ee52f` / `335e244` | contained in `dev` | Merged. |
| `backup/b2-*`, `backup/v2-checkpoint-*` | various | contained in `dev` | Safety copies; now historical. |
| `feat/ai-timetable-agent-mvp` | `978edf4` | 318 behind, 1 ahead | **Abandoned.** The 1 commit is a build flag (`chore(build): pass --dangerouslyUseNextVersion`). |
| `fix/timetable-filters-crash` | `2c8e75d` | remote branch gone | Stale local artifact. |
| `spike/assistant-v1-workers` | `f415648` | pre-V2 spike | Historical. |

**GIT.** No tags exist in the repository, so there is no release marker to anchor "what shipped."

### 2.2 Worktrees

```
/Users/thomaswu/Workspace/next-web                        c28718d [dev]
/Users/thomaswu/workspace/next-web/.worktrees/assistant-v2-1-ux    2760617
/Users/thomaswu/Workspace/next-web/.worktrees/assistant-v2-3-5-b2  51e726f
```

Both worktrees are clean and their branches are fully contained in `dev` (GIT). They are now redundant. The Oct 28 audit's central warning — "the newest code lives only in a worktree" — **is resolved**: everything is on `dev` and pushed. The residual risk inverted: the repository root is now the correct place to look.

### 2.3 The `main` gap — the most consequential release fact

Files present in `dev` but **absent** from `origin/main` (GIT):

| Path | What is lost |
|---|---|
| `lib/assistant/presentation.ts` | The entire rich-UI claim/ledger system; also the ordinal ordering source. |
| `lib/assistant/discovery/**` | Constraint-based course discovery (rank, constraints, topic match, evidence). |
| `lib/assistant/timetable-context.ts` | The planner→model bridge (the saved-week digest). |
| `lib/assistant/timetable-preview.ts` | Hypothetical combined week preview. |
| `lib/assistant/course-referent.ts` | "This course", "the second one", page-course binding. |
| `lib/assistant/telemetry.ts` / `telemetry-store.ts` | Usage and run accounting. |

`origin/main` **does** have `check_plan_conflicts.ts` and 9 catalogue tools (`ASSISTANT_SERVER_TOOL_NAMES` on `main` lists exactly 9 entries; `dev` lists 13 — SOURCE via `git show origin/main:lib/assistant/tools.ts`).

**Interpretation (not fact):** if production deploys `main`, the live assistant is a read-only catalogue chatbot with a single timetable-fit check — no discovery, no rich UI, no preview, no cross-turn references. If production deploys something else, that build is unreproducible from the repository. Either way, **there is no evidence in this environment that V2 as implemented is serving students.** Deployment state is UNVERIFIED.

### 2.4 Verification status of `dev`

| Gate | Result | Evidence |
|---|---|---|
| `vitest run` | **293 files / 2,593 tests passed**, 26s | TEST |
| `eslint . --max-warnings=0` | **pass**, exit 0 | TEST |
| `tsc --noEmit` | **FAIL**, exit 1 — `tests/components/admin-assistant-settings.test.tsx(114,28)`: `Element` not assignable to `HTMLElement` | TEST |
| Production build | Not run (expensive) | UNVERIFIED |
| Browser acceptance | Not run | UNVERIFIED |
| Live-model eval | Not run (cost); newest artifacts are 2026-10-26 | UNVERIFIED |

**Why the typecheck failure matters:** `.github/workflows/ci.yml` runs `lint`, `tsc --noEmit`, and `test`, but is triggered only on `push: branches: [main]` and on pull requests (SOURCE). So `dev` never gates itself, and a `dev → main` pull request would **fail CI on the typecheck step** before any review. This is a one-line fix in a test file, but it is currently a hard blocker on the only documented path to production.

**Why the eval lapse matters:** the newest evaluation artifacts predate the V2.3.5-D admin/telemetry work and predate `dev`'s 2026-11-01 commits. All eval claims in the docs describe `51e726f`/`15723e0`, not `dev`. No live-model run has ever been recorded against the current baseline.

### 2.5 Milestone status as of this baseline

| Milestone | Capability | Status | Note |
|---|---|---|---|
| V1 / V1-E | Read-only catalogue assistant, tool use, multilingual, semantic actions | **Done, in `dev`** | Foundation. |
| V2.0–V2.2 | CopilotKit v2 headless chat, access modes, rate limits, 13 tools | **Done, in `dev`** | |
| V2.3 | Timetable understanding (digest, preview, conflict check), referents | **Done, in `dev`** | |
| V2.3.5-A | Explicit rich UI gated by `present_response` | **Done, in `dev`** | |
| V2.3.5-B/B.2/B.3 | Discovery engine, mutual clashes, compaction, semantic acceptance | **Done, in `dev`** | Holdout gate historically missed (§9.3). |
| V2.3.5-D | Admin limits, usage ledger, cost estimates, telemetry pruning | **Done, in `dev`** — *new since the Oct 28 audit* | Cost UI needs unset env vars (§9.4). |
| **V2.3.5-C** | Durable session / shortlist / proposal state | **Not started** | Explicitly out of scope in the closure doc. |
| **V2.4** | Approved write actions | **Not started** | |
| **V3 (2026-11-08 spec)** | `draft_week`, candidates, apply/save, Markdown chat | **Not started, 0 lines.** `draft_week` appears in exactly one file — the spec itself — across **all** branches (`git log --all -S draft_week` returns nothing). | |

### 2.6 The V3 specification itself

`docs/superpowers/specs/2026-11-08-what2reg-ai-v3-design.md` is **untracked** (`git status` shows `??`; `git log` on the path is empty). It is dated nine days after `dev`'s last commit. It is a behaviour contract, not an implementation plan, and it explicitly forbids implementation until approved.

**Important framing for the next discussion:** this document is *one proposal*. It is not a decision, it is not merged, and per the brief it should not be treated as authoritative. Several of its premises are factually wrong about the current code (§6.3, §7.2). Its *product instinct* — simplify chat to Markdown, move week-building to the timetable page — is defensible and I assess it favourably in §11. Its *migration instructions* need correction.

---

## 3. What What2Reg is, as a product

### 3.1 Student-facing surfaces

| Route | Purpose | Assistant present? |
|---|---|---|
| `/` | Home search, popular courses, statistics, app-store banner | Bubble suppressed on `/` (SOURCE) |
| `/catalog/[...departments]` | Browse by faculty/department | Yes |
| `/course/[code]` | Course detail, instructors, description, ILO | Yes (page context: course code) |
| `/reviews/[code]/[...prof]` | The core asset: per-instructor reviews + **Add to Timetable** | Yes (page context: course + instructor) |
| `/professor/[...name]` | Everything an instructor teaches | Yes |
| `/search/course/[code]`, `/search/instructor/[...name]` | Search result pages | Yes |
| `/submit/[code]/[prof]` | Write a review | Yes (suppressed on `/admin`, auth pages) |
| `/timetable` | Personal planner: search → sections → add → week grid | Yes |
| `/compare/[token]` | Shared read-only timetable | Yes (`shared_timetable` context) |
| `/admin/*` | Admin console incl. assistant access/limits/usage | **Suppressed** |
| `/ai` | Documentation for the public MCP server | No assistant |

**SOURCE:** `lib/assistant/page-context.ts` (route→context mapping, hardened against attacker-controlled URLs), `components/assistant/assistant-launcher.tsx` (suppressed prefixes).

The assistant is mounted once, site-wide, from the root layout inside `DesktopAssistantGate` (`app/layout.tsx:154-156`). There is exactly one CopilotKit provider and one agent id (`"default"`) — not one per page.

### 3.2 Domain model

The platform has **two distinct data worlds** that meet at only a few points:

**World A — the catalogue and reviews** (read-mostly, shared by everyone):
- `course_noporf` — course catalogue (code, EN/ZH titles, credits, faculty, department, offered flag, type, suggested year).
- `prof_with_course` — instructor×course rating aggregates (result / grade / difficulty / reward / attendance + comment counts).
- `offer` × `schedule` × `time_location` — who teaches which section, in which term, at what time and place.
- Comment/reply/vote tables — the reviews.

**World B — the personal planner** (per-student, mutable):
- `timetable_plan` — `(id, client_ref, owner_clerk_id, name, year, sem, payload jsonb, revision, share_token, …)`. RLS enabled, only `service_role` granted; access scoped in application code by `owner_clerk_id` (SOURCE: `supabase/migrations/20260921_timetable_plan.sql`).
- `payload` = `{ schemaVersion: 1, sections: PlanSection[] }`, where `PlanSection` = `{ key, courseCode, courseTitle, prof, section, credits, color, schedules[] }` and each schedule is `{ date: MON..FRI, time: "HH:MM-HH:MM", location }`.
- Client mirror in `localStorage` under `timetable:store:v1:<userId>`, with an **outbox** of queued mutations and per-plan `syncState`.

**World C — assistant operations** (new, V2.3.5-D):
- `app_config` gains `ai_quota_per_hour/per_day`, `ai_max_turns`, `ai_history_turns`, `ai_max_steps`, `ai_max_output_tokens`, `ai_timeout_ms`, plus `ai_assistant_access`.
- `assistant_turn_charges` — idempotent per-turn quota claim (PK on `user_hash, turn_key`).
- `assistant_usage_events` — content-free run telemetry (outcome, steps, tool calls, tokens, error class, duration).

### 3.3 How the worlds connect

This is the single most important diagram for V3:

```
Planner (React, localStorage + outbox)
   │  buildTimetableContextPayload() → JSON digest
   │  useAgentContext(TIMETABLE_CONTEXT_DESCRIPTION, …)
   ▼
CopilotKit provider ──POST /api/copilotkit/agent/default/run──► CopilotRuntime (in-memory runner)
                                                                      │
                                                     DeepSeek Flash ◄─┘
                                                           │
                              ┌────────────────────────────┼──────────────────────────┐
                              ▼                            ▼                          ▼
                     catalogue tools (9)        discover_course_candidates    check_plan_conflicts
                     (Supabase reads)           (bounded pool + ranking)      preview_timetable
                              │                            │                  (pure, no writes)
                              ▼                            ▼                          ▼
                        text + present_response claims → rich blocks        text + preview diff
                                                                                     │
                                                                        NOTHING WRITES BACK
```

**There is no write path from the assistant to `timetable_plan`.** Confirmed three ways: no mutating tool exists in `ASSISTANT_SERVER_TOOL_NAMES`; a repository test scans the assistant tree for planner mutators and the plans API and allowlists tool names (`tests/assistant/read-only-planner.test.ts`); and the prompt instructs the model to refuse mutations. This is enforced by architecture, not by prompt obedience — the right choice.

---

## 4. The timetable system (independent of AI)

### 4.1 What a student can actually do today

| Step | Behaviour | Source |
|---|---|---|
| Open `/timetable` signed out | Sign-in prompt | `app/timetable/page.tsx` |
| Signed in, no plan | "Create timetable" → creates a plan for the **env** term | same |
| Search | Course or instructor; keyword + faculty + department; 20/page; debounced hook | `planner-sidebar.tsx`, `use-catalog-search.ts`, `search_planner_courses` RPC |
| Inspect a course | Course detail → instructor list → that instructor's sections with day/time/room | `planner-sidebar.tsx` |
| Add a section | Adds immediately. If another section of the same course is saved, it **replaces** it (with a toast). No clash blocking. | `TimetableScheduleCard`, `applyAddSection` |
| Remove | Per section, from the list | `section-list.tsx` |
| Multiple plans | Create / rename / switch / delete (confirm dialog) | `plan-header.tsx` |
| Week view | Monday–Friday, 08:00–20:00 fixed, colored blocks, conflict border | `week-grid.tsx` |
| Conflicts | Counted and highlighted, **never prevented** | `detectScheduleConflicts` |
| Share | Token → `/compare/[token]` (requires sign-in to view) | share routes |
| Compare | Two weeks + common free time | `compare-client.tsx`, `common-free.ts` |
| Persistence | localStorage + debounced outbox flush; 409 → `conflict` state with keep-local/use-server | `planner-provider.tsx` |

**Enforced invariants (SOURCE):**
- One section per course (`applyAddSection` returns `same-course`; `applyReplaceSection` drops other sections of that course).
- No duplicate section keys.
- Plan payload bounded at 30 sections / 20 meetings per section / 64 KB.
- Optimistic concurrency: `baseRevision` must equal current, else 409; unique `(owner_clerk_id, client_ref)`; idempotent create.

**Not enforced / not present:**
- Clash prevention (deliberate, arguably correct — students need to stage conflicting alternatives).
- Credit cap (computed as a display total only).
- Prerequisites, seats, exam format (no data exists).
- Any import from the university system.
- Any shortlist/bookmark/wishlist concept.
- Weekend meetings.

### 4.2 Data-model limits that constrain V3

**Hard limit: Monday–Friday only.**

```17:31:lib/timetable/schema.ts
const WEEK_DAYS = ["MON", "TUE", "WED", "THU", "FRI"] as const;
...
  if (!WEEK_DAYS.includes(date)) return null;
```

`normalizeSchedule` returns `null` for `SAT`/`SUN`, and `normalizePlanSection` silently drops the schedule. So a Saturday meeting is **lost on write**, not merely hidden. The grid is also fixed to 08:00–20:00 (`START_MINUTES = 8*60`, `TOTAL_MINUTES = 12*60` in `week-grid.tsx`).

The V3 spec correctly identifies this and correctly notes that already-dropped weekend meetings cannot be recovered. It is an honest, real limitation.

**Subtle consequence worth naming:** `lib/assistant/discovery/schema.ts` *does* accept `SAT` in `avoidDays`, and `discovery/sections.ts` parses Saturday meetings — then sets `plannerSupported = false`, excludes them from `planSection`, and marks `meetingsComplete = false`. So the model can learn that a Saturday-only GEST exists and describe it accurately, while the student is structurally unable to add it. The `incomplete` fit flag prevents a false "clash-free" claim, which is good — but the product can still recommend something unusable.

**Second limit: two definitions of "current term."**

| Consumer | Source |
|---|---|
| Catalogue RPCs, `get_schedule_list`, discovery, `preview_timetable`, `check_plan_conflicts`, admin | `app_config.current_year / current_sem` (**database**) |
| Planner page, plan creation, active-plan selection, migration, `use-timetable-context` | `NEXT_PUBLIC_CURRENT_YEAR / NEXT_PUBLIC_CURRENT_SEM` (**build-time env**) |

Evidence: `lib/config/app-config-core.ts:45`, `lib/database/get-schedule-list.ts:50`, `lib/assistant/timetable-tools.ts:39`, `lib/assistant/discovery/discover.ts:64` versus `app/timetable/page.tsx:16`, `components/timetable/planner-provider.tsx:322-328,364,525-527`, `planner-sidebar.tsx:22`, `timetable-schedule-card.tsx:13`, `lib/timetable/current-term.ts`.

They agree today (both `2026`/`1`), so nothing is visibly broken. But the moment the term rolls and only the database is updated, the planner will create and select plans for the **old** term while the catalogue serves the new one — and the assistant will answer `no_plan`. This is a latent, high-severity, easily-fixed defect. The V3 spec's §"Current term" is correct on this point and should be adopted regardless of what else happens to V3.

**Third limit: active-plan fallback.** `activePlan` falls back to `Object.values(store.plans)[0]` when no plan exists for the term (`planner-provider.tsx:525-531`), so a stale-term plan can silently become "the" plan. The V3 spec wants to remove this fallback. Agree.

### 4.3 Pre-enrolment vs add/drop — an honest assessment

The two UM windows impose genuinely different product shapes, and the current implementation supports **neither** well.

**Pre-enrolment** (research what to take, often before final schedules and venues exist):
- Needs: browse, compare, and **keep a shortlist across sessions**.
- What exists: discovery ranking works and doesn't require sections. `SMALL_REVIEW_SAMPLE` caveats are handled well.
- What's missing: **there is no shortlist at all.** `rg` across the repo finds no bookmark/wishlist/favorite store. The only "save" mechanism is adding a section to a timetable plan — which requires section data that may not exist yet, and which is semantically wrong for pre-enrolment.
- Verdict: **this workflow is not supported.** It is the single clearest product gap.

**Add/drop** (an assigned timetable exists; make targeted changes):
- Needs: import the assigned timetable, then evaluate alternatives against it.
- What exists: excellent fit-checking, conflict detection, preview diffs, and replacement semantics — *given* a saved week.
- What's missing: **there is no way to get the assigned week in.** A student must hand-search and hand-add every pre-assigned course. That is precisely the friction the historical tool solved.
- Verdict: the reasoning half is strong; the bootstrapping half is absent.

**The asymmetry is the key strategic insight for V3:** the expensive, hard part (deterministic clash/oracle logic, ranking, diffs) is already built and tested. The missing part (import + shortlist) is comparatively cheap and is pure product value with almost no AI content.

---

## 5. The AI assistant — implementation reality

### 5.1 Runtime architecture

| Layer | Implementation | Notes |
|---|---|---|
| UI | `@copilotkit/react-core` **1.79.1**, headless (`/v2` + `/v2/headless`) | Custom docked panel, not the stock sidebar |
| Provider | One `CopilotKitProvider` in `AssistantPanel`, rendered via portal | Mounted site-wide, lazily via `dynamic(ssr:false)` |
| Runtime | `CopilotRuntime` + `BuiltInAgent`, agent id `default` | `app/api/copilotkit/[[...slug]]/route.ts` |
| Runner | `InMemoryAgentRunner({ maxThreads: 16, maxRunsPerThread: 8, maxBytes: 2MB })` | **No durable conversation** |
| Model | `@ai-sdk/deepseek` → `https://api.deepseek.com`, default `deepseek-flash` | `lib/assistant/model.ts` |
| Thinking | `off` by default; `low` sets `deepseek.thinking.enabled` + `reasoningEffort: low` | DeepSeek-specific |
| Auth | Clerk `auth()` + `canUseAssistant()` on every request | 401 / 403 / 503 |
| Quota | `claimAgentTurn` → Supabase RPC, atomic, idempotent per turn key | Fails closed |
| Telemetry | Content-free `assistant_usage_events` + per-step metric logs | No prompt/reply text |
| Caps | 30 turns/conversation, 8 history turns, 2,000 output tokens, 8 steps, 30s timeout, 30/hr, 80/day, 512 KB wire, 256 KB prepared | All env- or DB-overridable |

**Request path (SOURCE):** client `send()` → `runAgent` → `POST /api/copilotkit/agent/default/run` → auth → access → config (env overlaid by DB) → turn cap → payload caps → quota claim → `prepareRunMessages` (history shaping) → runtime → DeepSeek → stream → usage finalisation inside the stream.

### 5.2 Tool inventory (15 tools)

**Server (13)** — all read-only:
`search_catalog`, `count_courses`, `get_course`, `get_course_description`, `get_course_ilo`, `get_instructor`, `get_course_reviews`, `count_reviews`, `get_course_sections`, `discover_course_candidates`, `present_response`, `check_plan_conflicts`, `preview_timetable`.

**Client (2)** — `navigate` (router push, followUp), `filter_catalog_results` (mutates the mounted list's client-side filter, followUp).

**Observation — tool-surface overlap.** Three tools answer "will this fit my week?":
- `check_plan_conflicts` — one course, per-section, against the saved plan only; returns `combination: "individual_only"`.
- `preview_timetable` — up to 3 added/replacing sections, combined, full week, diffs.
- `discover_course_candidates` with `required.noClash` — per-candidate fit during ranking.

The prompt and tool descriptions spend real effort de-conflicting them ("do not call `check_plan_conflicts` first for the same sections", "individual results do not prove mutual compatibility"). That is a prompt-level patch over an API-surface overlap. It is a legitimate simplification target for V3 that does not require removing capability.

**Observation — description length.** `DISCOVER_COURSE_CANDIDATES_DESCRIPTION` is ~2,800 characters; the system prompt is 46 long lines. For a Flash-tier model with `maxSteps: 8`, that is a large instruction surface. It works (evals show correct tool selection at high rates) but every added tool taxes it.

### 5.3 Context management — five separate injected contexts

The agent middleware rewrites the run before it reaches the model (`lib/assistant/agent.ts:50-98`):

| Context | Producer | Purpose |
|---|---|---|
| `PAGE_CONTEXT_DESCRIPTION` | `describePage(pathname)` | Route + validated course/instructor keys |
| `TIMETABLE_CONTEXT_DESCRIPTION` | `buildTimetableContextPayload` → digest | Saved week, pre-analysed (conflicts, gaps, day parts, earliest, busiest) |
| `TIMETABLE_PREVIEWS_CONTEXT_DESCRIPTION` | last 2 previews | Snapshots + `stale` flag vs current planner version |
| `CATALOG_RESULTS_CONTEXT_DESCRIPTION` | visible result sets | `resultSetId`s for "filter to those" |
| `DISCUSSED_COURSES_CONTEXT_DESCRIPTION` | prior turns | Ordinal order across turns |
| `VISIBLE_BLOCKS_CONTEXT_DESCRIPTION` | rich blocks actually shown | Which courses/cards the student saw |
| `COURSE_REFERENT_DESCRIPTION` | resolver | Server-computed referent |
| `TIMETABLE_SCENARIO_DESCRIPTION` | resolver | saved vs preview vs ambiguous |
| `CONFLICT_VERIFICATION_CONTEXT_DESCRIPTION` | prior checks | Prevents re-checking |

This is a lot of derived state pushed per turn. It is why the assistant is good at follow-ups — and why token cost and prompt complexity are high.

**Design note:** the timetable digest is *pre-computed*, not raw. The planner computes conflicts, gaps, day-parts, earliest/latest, busiest days server-side-in-the-browser and ships labels; the model is told not to recompute them. This is the correct architecture — deterministic facts in TypeScript, language in the model.

### 5.4 Capability matrix — what actually works

| Capability | Status | Evidence |
|---|---|---|
| **Read/interpret** course, description, ILO, instructor, reviews, counts, sections | ✅ Operational | 9 tools; typed output schemas; rating scale + `sampleSize` injected (`academic-facts.ts`) |
| **Retrieve/recommend** courses under constraints | ✅ Operational, bounded | `discovery/*` ~2,400 lines; 150/600/8000 bounds; ranking with confidence shrinkage toward neutral |
| **Inspect/validate** a timetable | ✅ Operational | `check_plan_conflicts`; `analyzeTimetable`; three-valued fit (`verified_no_clash`/`confirmed_clash`/`incomplete`) |
| **Produce hypothetical plans/previews** | ✅ Partially — up to 3 added sections, rendered as a diff | `preview_timetable` → `origin: added/saved`, `replaces[]`, `facts.week`, conflicts |
| **Produce a whole week from a description** | ❌ Absent | No `draft_week`; discovery returns per-course winners, not a combined schedule |
| **Modify website/timetable state** | ❌ Absent by design | No mutating tool; read-only test enforces it |
| Navigate pages | ✅ | `navigate` client tool |
| Filter an existing catalogue list | ✅ | `filter_catalog_results`, client-side |
| Compare two courses side by side | ⚠️ Prose/tables only | No compare tool or block |
| Persist anything across reload | ❌ | In-memory runner |
| Work below 1024px | ❌ | `DesktopAssistantGate` |

**Source:** `lib/assistant/tools.ts:54-68`, `discovery/*`, `timetable-preview.ts`, `check-plan-conflicts.ts`, `tests/assistant/read-only-planner.test.ts`.

### 5.5 The Generative UI subsystem — what it costs and why it exists

**Size:** `presentation.ts` 925 lines + `catalog-result-sets.ts` 343 + `discussed-courses.ts` 253 + `visible-blocks.ts` 242 + `course-referent.ts` 558 + 5 renderers (~1,100 lines) ≈ **3,400 lines** of the assistant's 11,152.

**Mechanism:** the model does not draw cards. It calls `present_response` declaring *what it wants shown*; the ledger validates each claim against what actually happened this turn (was the course looked up? did the lookup succeed? is this the deduplicated winner? were all recommended codes in evidence?) and only then mounts a renderer. Receipts report `ready`/`missing_lookup`/`lookup_failed`, and the prompt is explicit that a receipt is not proof of visibility.

**Why this is good design:** it prevents orphan cards, stale cards, and cards for courses that were never successfully retrieved — the classic failure mode of "render whatever the model touched."

**Why it is expensive:** five interacting modules, ~2,000 lines of tests, and a per-turn ledger seeded from message history. Every rich-UI change touches claim parsing, eligibility, dedup, and rendering.

**The hidden cost — and the single most important technical finding in this audit — is in §6.3.**

---

## 6. Architectural decisions and constraints that matter most for V3

### 6.1 Decisions that are settled and sound — preserve

1. **Deterministic domain logic in TypeScript; language in the model.** Search, ranking, clash detection, gap analysis, and diffing are all pure functions. The model orchestrates and explains. This is the project's best decision and should not be revisited.
2. **Read-only boundary by construction.** No mutating tool exists. A test enforces the tool allowlist. Any V3 write capability must be a *new, explicit, separately-audited* surface — not a relaxation of this one.
3. **Evidence-gated rich UI.** Even if V3 removes the cards, the *principle* (claim + validate before rendering) is right.
4. **Typed tool outcomes.** `invalid_request` / `not_found` / `temporarily_unavailable` / `no_timetable` / `term_mismatch` / `needs_section` / `interrupted` are distinguishable, and the prompt tells the model to treat them differently. This prevents "nothing exists" from being said when the real meaning is "the lookup failed."
5. **Local-first planner with outbox + optimistic concurrency.** Survives offline, coalesces mutations, detects 409 conflicts, offers keep-local/use-server.
6. **Pre-computed context digests.** The model receives facts, not raw data to reason over.
7. **Quota claimed once per logical turn**, idempotently, with a content-bound turn key and a replay cap.

### 6.2 Decisions that are now constraints — live with them or pay to change

| Constraint | Consequence for V3 |
|---|---|
| `MON`–`FRI` schema | Weekend classes cannot be stored, previewed, or planned. Extending means a schema version bump + migration + grid changes + discovery alignment. **Cheap to do now, expensive after weekend data accumulates elsewhere.** |
| Env-based planner term | Two sources of truth for "now". Must be reconciled before any term rollover. |
| In-memory runner | No conversation survives reload or isolate recycling. Any "remember my shortlist" idea needs real storage. |
| 1024px gate | No mobile planning. Any V3 flow that assumes phones is blocked. |
| DeepSeek-only model layer | Switching providers means rewriting `model.ts` (`createDeepSeek`, `providerOptions.deepseek.thinking`). The "swap a string" claim from the Sept design docs is no longer true. |
| `filter_catalog_results` is a frontend tool with `followUp` | Forces a second run per use; part of why `maxRunsPerThread: 8` exists. |
| Privileged Supabase key everywhere | Ownership is enforced in application code, not by RLS. One missing `.eq("owner_clerk_id", …)` is a cross-user leak. |

### 6.3 ⚠️ The `present_response` trap — the most important finding in this report

The V3 spec instructs:

> "Remove `present_response`, `planRichBlocks`, the course, section, catalog, recommendation, and timetable-preview renderers, `preview_timetable`, and `filter_catalog_results`." (spec §"Chat")
> "Ordinals do not depend on a mounted card." (spec §"Chat")

**The second sentence is correct. The first instruction, as written, breaks the first sentence's guarantee.**

**Why (SOURCE, verified):** ordinal resolution for "the second option" after a discovery turn flows through `present_response`'s *arguments*, not through the discovery result.

```
courseReferentFromRun()                                    course-referent.ts:430-479
  └─ reads VISIBLE_BLOCKS_CONTEXT_DESCRIPTION
       └─ parseVisibleRecommendations()                    visible-blocks-context.ts:32
            └─ blocksForTurn() → planRichBlocks()          visible-blocks.ts:173-207
                 └─ requires activePresent(...)            presentation.ts:768-856
                      └─ activePresent() finds a
                         PRESENT_RESPONSE_TOOL_NAME call   presentation.ts:612-639
```

And independently:

```
summarizeDiscussedCourses()                                discussed-courses.ts:197
  └─ recommendationOrderForTurn()                          discussed-courses.ts:69-102
       └─ activeRecommendationCourses()                    presentation.ts:866
            └─ activePresent(...)  →  present_response    presentation.ts:612
```

Discovery results contribute to *evidence validation* (`discoveryEvidenceFromCalls`, `evidence.ts:116`) but never to *ordering*. The tests confirm this coupling — every "second option after discovery" fixture includes a `present_response` call:

```101:118:tests/assistant/discussed-courses.test.ts
  it("uses presented discovery shortlist order for ordinals", () => {
    const messages: DiscussedMessage[] = [
      { role: "user", content: "Suggest some GE courses" },
      {
        role: "assistant",
        toolCalls: [
          { id: "d1", function: { name: DISCOVER_COURSE_CANDIDATES_TOOL_NAME, ... } },
          { id: "p1", function: { name: PRESENT_RESPONSE_TOOL_NAME,
              arguments: '{"recommendations":{"courses":["GEST1006-002","GESB1013"]}}' } },
        ],
      },
```

**So:** if V3 deletes `present_response` and also deletes the recommendation renderers, "show me easy GESTs" → "tell me about the second one" loses its ordering source and returns either `none` (model guesses) or `ambiguous`. That is exactly the P0 defect that commit `64d8b64` fixed and that `tests/assistant/discussed-courses-discovery.test.ts` was written to prevent.

**Correction V3 needs:** before or with the removal, relocate the ordering source to the *tool result itself* — i.e. make `discover_course_candidates`'s `candidates[]` array (already ordered by `rank`) the authoritative ordinal sequence, read directly from the tool message by `discussed-courses.ts` and `course-referent.ts`. That is a small, well-scoped change that *also* removes the need for `present_response` to carry `recommendations`. It makes the spec's simplification achievable — but it is a prerequisite, not a follow-up.

**This is the single most valuable piece of context this audit can hand to the next design discussion.**

### 6.4 Duplication worth naming

| Duplication | Where | Risk |
|---|---|---|
| Two section→`PlanSection` builders with different weekday rules | `discovery/sections.ts:121` vs `timetable-candidates.ts:57` | Divergent behaviour between "discovery says fits" and "preview says clashes". Low today, real over time. |
| Three conflict computations | `detectScheduleConflicts`, `conflictsForCandidate`, preview's `analyzeTimetable` | All correct, all must stay consistent. |
| Overlapping fit tools | `check_plan_conflicts` vs `preview_timetable` | Prompt-level disambiguation is fragile. |
| Two term sources | env vs `app_config` | §4.2 — latent defect. |
| MCP tools vs assistant tools | `lib/mcp/*` vs `lib/assistant/tools.ts` | Good news: the assistant **reuses** `lib/mcp/data/*` and `lib/mcp/schemas.ts`, so there is one data-access layer. Field allowlists, truncation, and hidden-review rules are shared. This is well-factored. |

### 6.5 Unnecessary complexity — honest list

1. **`present_response` as a separate tool whose only job is to declare intent.** The model could simply answer, and the renderer could infer blocks from validated tool results. The ledger's *validation* is valuable; the *declaration protocol* is overhead. V3 is right to question it — but see §6.3.
2. **Five injected contexts** where three would likely do (`PAGE`, `TIMETABLE`+`PREVIEWS` merged, `REFERENT`). Each is a maintenance and token surface.
3. **`filter_catalog_results` as a `followUp` frontend tool.** It narrows a list already in the client. Doing this without a model round-trip would be faster and cheaper; doing it via a tool costs a full run.
4. **The 12,000-char `shrinkDiscoverResult` ladder** — pragmatic and tested, but a symptom of returning too much structure per candidate. A leaner candidate schema would remove the need.

### 6.6 Coupling to DeepSeek

```34:40:lib/assistant/model.ts
export function createAssistantModel(config: AssistantConfig, signal?: AbortSignal) {
  if (!config.apiKey) throw new Error("AI_API_KEY is not configured");
  const deepseek = createDeepSeek({ apiKey: config.apiKey, baseURL: config.baseURL,
    fetch: withTimeout(fetch, config.timeoutMs, signal) });
  return deepseek(config.model);
}
```

plus `thinkingProviderOptions()` emitting `{ deepseek: { thinking: … } }`.

The September design docs planned OpenRouter with three candidate models and "changing the model is changing a string." That is no longer the case: provider selection, thinking control, and reasoning replay are all DeepSeek-shaped. This is a reasonable, pragmatic consolidation — but it should be recorded as a decision, and any V3 cost/model discussion must start from "DeepSeek Flash, 30s timeout, 8 steps, 2,000 output tokens," not from the old multi-model table.

### 6.7 Historical eval posture (read as claim, not proof)

| Artifact | Result | Status |
|---|---|---|
| B.3 dev | 65/72 turns (90.3%); discovery correct 36/36 | DOC |
| B.3 frozen holdout | 14/18 (77.8%); discovery **15/18 (83.3%)** vs a 90% gate | DOC — gate **missed** |
| Semantic acceptance | 18/18 holdout, 8/8 shadow | DOC — team-run, not independent |
| Newest artifact on disk | 2026-10-26 | GIT |

**Crucially, the Oct 28 audit documented a grader blind spot:** a turn where `get_course` returned `needs_clarification` (the request was *not* fulfilled) still scored **pass**, because the grader checks discovery presence, course mention, forbidden-term absence, and a tool-call ceiling — not tool-level success or answer completeness.

That specific referent defect has since been fixed in source (§6.3 shows ordering now works *via* `present_response`). But the **grader weakness itself was not fixed** — no change to `evals/assistant/*grade.ts` addresses it. So current eval scores should be read as an upper bound on tool-selection quality, not as product correctness.

No live-model run has been made against `dev`.

---

## 7. Where the systems meet — and the seams

### 7.1 The bridge is one JSON digest

`useTimetableContext()` serialises the active plan into a bounded digest and pushes it via `useAgentContext`. The digest is **pre-analysed**: days with meetings, first/last, gaps, day-parts busy/free, per-meeting labels, conflicts with overlap windows, unscheduled sections, totals, `complete`, `truncated`, `localOnly`, `otherPlansThisTerm`, plus `today`/`tomorrow` in `Asia/Macau`.

It degrades gracefully through four compaction stages down to a skeleton when it exceeds 8,000 chars — always setting `complete: false` when it drops information (SOURCE: `timetable-context.ts:339-470`). This is careful, honest engineering.

**Limitation:** the digest is *the* only channel. Tools like `check_plan_conflicts` and `preview_timetable` read the timetable from a server-side slot that the middleware fills by parsing that same context. So the assistant's notion of "my week" is exactly as good as the client's serialisation — and if the planner hasn't hydrated (signed out, loading, server failed), the tools correctly return `no_timetable` rather than assuming empty.

### 7.2 Seam quality — the honest verdict

**Good seams:**
- Planner → model: versioned, bounded, pre-analysed, `stale`-aware.
- Tools → analysis: `analyzeTimetable` is a pure function over `PlanSection[]`, reused by digest, conflict check, and preview.
- Tool failure → prompt: typed outcomes the model is instructed to distinguish.
- MCP ↔ assistant: shared `lib/mcp/data/*`, so one query layer serves both surfaces.

**Weak seams:**
1. **The assistant cannot see what it cannot serialise.** Weekend classes are invisible (§4.2).
2. **Two term sources** (§4.2).
3. **Preview state lives only in chat messages.** `summarizeTimetablePreviews` re-parses tool results from message history, keeps 2, caps at 1,200 chars, and computes `stale` against the current planner version. Clever — but it means a "preview" evaporates when the message window drops it (8 history turns). V3's proposal to move candidate state onto the timetable page is addressing a real weakness.
4. **Ordinal ordering depends on `present_response`** (§6.3).

### 7.3 The pre-existing capability V3 should notice: `preview_timetable` already produces a diff

This is the most under-appreciated asset in the codebase. `preview_timetable` already returns:

- `sections[]` each tagged `origin: "saved" | "added"` with optional `replaces` (the label of the section it displaces);
- `replaced[]` (courses whose section changed);
- `partial[]` (sections with unsupported meetings);
- `facts.conflicts[]` (full-week, with overlap windows), `facts.unscheduled[]`, `facts.complete`, `facts.week[]` (per-day meeting strings);
- `version` for staleness, `term`, `kind: "saved" | "hypothetical"`.

That is **exactly the data model** V3's timetable-page candidate rendering needs ("In both: solid; candidate only: dashed Added; saved only: Leaving"). The V3 spec proposes a different transport (page state, up to 3 candidates), but the *shape* already exists and is tested.

**Implication:** V3's candidate UI is substantially a *rendering and state-location* problem, not a new data problem. That materially lowers the cost estimate for the highest-value part of the spec.

### 7.4 The existing `baseRevision` machinery already implements V3's confirmation checks

V3 §"Confirmation checks" specifies: proposal exists → not already applied → not discarded → revision matches → re-check passes → apply.

The plan API already provides: `baseRevision` required, revision increment on write, `409` with the current row on mismatch, idempotent create by `(owner, client_ref)`, unique keys, `schemaVersion` validation, and one-section-per-course at the store layer.

**Missing for V3:** the *proposal* object (there is no proposals table — the spec says so explicitly, and storing it in browser state for one plan is adequate), the *re-check* step (must re-validate every section against the live catalogue before writing), and the *client* flow. All three are small relative to what exists.

**This is the strongest argument that V3 is more achievable than "V3" sounds.**

### 7.5 No import, anywhere

`rg` for paste/import/parse/Study Plan/myUM across `lib/timetable`, `lib/assistant`, `components/timetable` returns nothing relevant. The only migration that exists is `migrateLegacyCart` — converting the *old* `localStorage.timetableCart` shape into a plan, with schedules already structured.

So there is **no text parsing of any kind** in the current product.

---

## 8. Academic-context import — feasibility assessment

### 8.1 The historical precedent, accurately characterised

I cloned `UMHelper/UM_Course_Timetable_Helper` (2023-08-10 HEAD) and read `script.js`.

What it actually did:

- **Timetable paste** (`index.html:150`): "Copy your timetable from `isw.umac.mo/siweb` and paste here." It extracted course codes from pasted text, matched them against a bundled `courses.js`, and rendered a week.
- **Study Plan paste** (`index.html:152`): "Open your study plan, switch to *Print* mode, copy all the things and paste here." `script.js:1481-1590` parsed:
  - **completion status** via `/（(in)?complete)\s+([a-z]{2})\t/` → per-category `{completed, cat_code}`;
  - **category titles** via `/([^\n]+)\n([^\n]*\n)?[^\n]*[0-9]{1,2} credit(s)?/`;
  - then matched course codes to categories by character offset and *dropped completed categories*.

That is a **Study Plan / requirement-audit** parser, not merely a timetable parser — considerably more ambitious than "import my timetable."

**Caveats that must be stated plainly:**
- The format assumptions are from 2021–2023 against `isw.umac.mo`, a system the project's own docs describe as replaced by myUM/UM App. Regular expressions keyed to tab characters after `complete|incomplete` and to `N credit(s)` are fragile by nature.
- It depends on a **bundled course snapshot** (`courses.js`) and exact code-prefix matching; it has no notion of terms, sections, instructors, or venues in the way the current schema requires.
- Its output is a course-code list, not `PlanSection[]` with `{prof, section, schedules}`.

**Assessment:** the *product idea* is validated by history; the *parsing code* is not reusable. Any import must be rebuilt against current formats and verified with real samples — and the samples must be collected before the parser is designed, not after.

### 8.2 Feasibility, by capability

| Import target | Value | Difficulty | Why |
|---|---|---|---|
| **Study Plan text → completed courses + requirement categories** | Very high for pre-enrolment and for "what should I take next" | **High** — format drift, no schema for requirements, no verified samples | Needs a requirements domain model the site does not have. |
| **Timetable text → sections for one term** | Very high for add/drop day 1 | **Medium** — must map to `{code, prof, section}` and then resolve against `offers` | The resolution half already exists (`resolveCandidate`). |
| **Screenshot → courses** | Medium | **High** — and privacy-sensitive (student IDs) | Historical tool skipped it; correctly deferred. |
| **Manual paste of a code list → shortlist** | Medium | **Very low** | No parsing at all; just `split` + validate. |

**Recommendation (interpretation, not fact):** if import is pursued, start with the *last* row. A "paste course codes" box that validates against the catalogue and fills a shortlist delivers most of the pre-enrolment value at negligible cost and with no PII exposure. The Study Plan parser is a genuine project, not a feature.

---

## 9. Engineering health, constraints, and risks

Ordered by practical impact.

### 9.1 P0 — blocks any V3 implementation

| # | Issue | Evidence | Why it matters |
|---|---|---|---|
| 1 | **`dev` fails `tsc --noEmit`** | `tests/components/admin-assistant-settings.test.tsx:114` | A `dev → main` PR fails CI. The only reviewed path to production is closed. One-line fix. |
| 2 | **`main` lacks V2** | GIT tree diff (§2.3) | "What is deployed" is unanswerable. Any V3 planning must first establish the release baseline, or V3 will be built on a branch nobody can ship. |
| 3 | **`present_response` removal breaks ordinals** | §6.3 | The spec as written would regress a fixed P0 bug. Must be corrected *before* implementation planning. |
| 4 | **No live-model run against `dev`** | Newest artifact 2026-10-26 | Every quality claim describes an older commit. Unknown regressions from the D-admin work. |

### 9.2 P1 — high value, should be resolved in the V3 design

| # | Issue | Evidence | Consequence |
|---|---|---|---|
| 5 | **Two term sources** | §4.2 | Silent wrong-term planning at the next rollover. |
| 6 | **Weekend data model** | `schema.ts:17-31` | Cannot support Saturday classes; unrecoverable once dropped. |
| 7 | **No import path** | §7.5 | Add/drop's first hour is the product's weakest moment. |
| 8 | **No shortlist** | No bookmark/wishlist anywhere | Pre-enrolment workflow unsupported. |
| 9 | **1024px gate** | `desktop-assistant-gate.tsx:6` | Blocks any mobile-assuming V3 idea. |
| 10 | **Grader blind spot** | Oct 28 audit §6.3 | Eval scores overstate product correctness. |
| 11 | **No global cost cap** | D16 in `2026-09-24` design; only per-user 30/hr / 80/day + prepaid balance | With `access=everyone`, the only backstop against a runaway bill is the DeepSeek account balance. |
| 12 | **Cost UI unconfigured by default** | `usage.ts:31-39` needs `AI_PRICE_*_PER_MTOK`; absent from `.env.example` | The new admin cost panel will read "not configured" in practice. |

### 9.3 P2 — quality and drift

| # | Issue | Evidence |
|---|---|---|
| 13 | Discovery holdout gate historically missed (83.3% vs 90%) | DOC; attributed to ambiguous year-one CIS listings |
| 14 | Duplicated section→plan builders | §6.4 |
| 15 | Fit-tool overlap (`check_plan_conflicts` vs `preview_timetable`) | §5.2 |
| 16 | `eval/assistant/README.md` says `ASSISTANT_MAX_STEPS` is **5**; the constant is **8** | `README.md:30` vs `agent.ts:31` — DOC/CODE drift |
| 17 | `AGENT_MAX_STEPS` is a supported DB-overridable limit but absent from `.env.example` | SOURCE |
| 18 | Privileged DB key everywhere; ownership enforced only in app code | `lib/supabase/admin` usage in every timetable and assistant route |
| 19 | Review text may be empty/unreadable, weakening qualitative advice | Oct 28 audit §7.2.6 |
| 20 | No tags; no release marker | GIT |

### 9.4 Documentation health

132 documents under `docs/superpowers/` (39 specs, 43 plans, 52 verifications, 11 audits) for ~14,000 lines of assistant code. Volume is high relative to release discipline — the Oct 28 audit made the same observation, and the intervening work has **improved** matters (V2.3.5-D was properly specified, implemented, and verified), but no document yet records the `dev → main` release state.

**Specific staleness worth flagging:**
- The Sept design docs describe OpenRouter and three candidate models. Reality is DeepSeek-only.
- `docs/ai-timetable-agent.md` is explicitly marked superseded, but its cost model and "V1 scope" tables are still quotable and no longer true.
- The V3 spec (§2.4 of this report) misstates current behaviour in at least two places (term source; ordinal independence from `present_response`).
- Verification documents describe specific SHAs, several of which are no longer HEAD of anything.

---

## 10. Documentation vs. implementation — discrepancies found

| Doc claim | Reality | Severity |
|---|---|---|
| V3: "Ordinals do not depend on a mounted card" (implying independence from rich UI) | Ordinals depend on the `present_response` **tool call**, though not on a *mounted* card. Deleting the tool without relocating ordering breaks them. | **High** — would cause a regression |
| V3: "The catalogue already reads those columns" (`app_config`) | True for the catalogue and all assistant tools; **false for the planner**, which uses `NEXT_PUBLIC_*`. | Medium |
| Sept design: OpenRouter, swappable model string | DeepSeek-only with DeepSeek-specific `providerOptions`. | Medium |
| Sept design: "V1 scope: paste import, shortlist, credit warning, prereq soft hint" | None of paste/shortlist/credit-warning/prereq exists. | Medium |
| Oct 28 audit: "newest code is unpushed, only in a worktree" | **Resolved.** All branches merged into `dev`; both worktrees contained. | Resolved |
| Oct 28 audit: "no quota UI, no usage/cost dashboard, no run audit" | **Resolved** by V2.3.5-D. | Resolved |
| `evals/assistant/README.md`: `ASSISTANT_MAX_STEPS` is 5 | It is 8. | Low |
| V2 closure doc: "282 files / 2,472 tests" | `dev` is **293 files / 2,593 tests**. | Low (drift, not error) |

---

## 11. Independent assessment of the V3 direction

### 11.1 What I would preserve

1. **One assistant, one CopilotKit route, one agent id.** The spec gets this right. A second route for planning would duplicate auth, quota, telemetry, and prompt logic for no gain.
2. **Deterministic compiler/oracle, model only for intent.** The spec's `draft_week` sketch — a small intent struct, a pure compiler, no section lists emitted by the model — is exactly the right shape and matches existing practice.
3. **One section per course; named constraints are hard.** Already enforced; already documented in ranking.
4. **`check_plan_conflicts` stays.** It answers a distinct question ("does this one clash?") cheaply.
5. **Preview/candidate data shapes** (`origin`, `replaces`, per-day facts, conflicts, `version`). Reuse them.
6. **`baseRevision` + 409 + revision increment.** Already there.
7. **Typed failure outcomes.** Extend them; don't replace them.

### 11.2 Where I think the spec is right and the instinct is sound

- **Markdown-first chat.** The current chat spends ~3,400 lines deciding which cards to show, and the cards compete for a 380px panel. A Markdown-first reply with a small number of deliberate blocks would be cheaper to build, cheaper to run (fewer `present_response` calls, fewer `followUp` runs), and easier to make correct. The *only* thing that must be preserved is the ordering contract for ordinals (§6.3).
- **Move week-building to the timetable page.** The chat is the wrong surface for a week diff. The page has the grid, the width, the colors, and the persistence.
- **Candidates are ephemeral, proposals are per-browser, no proposals table.** Right-sized. A table would be premature.
- **"The assistant cannot add, remove, or replace saved sections."** Right. Applying a proposal through the existing plan mutation is the correct seam, and it preserves the read-only guarantee for everything except one explicitly-confirmed write.

### 11.3 Where I think the spec is wrong or under-considered

1. **The `present_response` removal is unsafe as written** (§6.3). Fix the ordering source first; then removal is clean.
2. **`draft_week` is scoped far beyond its evidence base.** A credit-target-driven compiler that fills a week from a "pool" until a load is met is a small optimizer. The spec calls this "not an optimizer," but it is one — it must search candidate combinations subject to clash constraints. The existing engine ranks *individual courses* and can *check* a combination; it cannot *search* one. That is genuinely new code, and it is the riskiest item in the spec.
3. **The UI surface described is large** — hover previews, fixed previews, arrow-key navigation, candidate switcher, diff labels (Added/Leaving), proposal bar, escape layering, search-over-week overlay, weekend column injection, hour-range extension. That is a full timetable redesign presented as a behaviour spec, and it is where most of the implementation risk actually lives — not in the compiler.
4. **It removes capabilities students may want** (`filter_catalog_results`, preview in chat) without evidence that they are unused. Neither has usage telemetry attached to it today. I would keep `preview_timetable` reachable from chat even if the primary surface moves to the page, because "show me what that would look like" is a natural conversational request.
5. **It does not address the two gaps with the highest student value** — import and shortlist (§4.3, §8.2). A V3 that ships `draft_week` but still cannot ingest a student's assigned timetable has solved the harder problem and skipped the more useful one.
6. **It does not resolve the release baseline** (§9.1). No V3 work is shippable until `dev` is green and `main` is a meaningful ancestor.

### 11.4 A simpler alternative I would put on the table

Given what already exists, the highest value-per-unit-risk sequence looks like this — **offered as an alternative for discussion, not as a recommendation to adopt**:

1. **Fix the baseline** (typecheck; decide and document the release path). Days, not weeks.
2. **Reconcile current term** to `app_config` everywhere. Small, removes a whole class of silent wrongness.
3. **Add a validated "paste course codes" shortlist.** No parser, no PII, no model. Delivers the pre-enrolment loop that does not exist at all today.
4. **Move `preview_timetable`'s existing diff onto the timetable page.** Reuse the tool result; add page state; no new domain logic.
5. **Then** consider the credit-target compiler, with the ordering relocation already done.

Steps 1–4 use machinery that exists and is tested. Only step 5 is genuinely new. That ordering front-loads student value and defers the risk.

---

## 12. Open questions the next discussion should resolve

These are decisions, not tasks. Each blocks or shapes implementation planning.

1. **What is the release baseline?** Is `main` the deploy source (in which case V2 is not live and the gap must be closed), or does `dev`-derived code deploy directly? No V3 plan is trustworthy until this is recorded.
2. **Is V2 in front of students at all?** The preview worker enforces `ASSISTANT_ACCESS_OVERRIDE=everyone` with a **read-only** DB and a **Clerk dev** instance, so it cannot serve real students. If V2 has never been in front of a real student, every product assumption in the V3 spec is untested — including whether students want a chat at all.
3. **Chat-first or timetable-first?** The spec says timetable-first for week building. Does chat remain the entry point for research, or does the whole assistant collapse into a panel that mainly navigates?
4. **Is a "whole week from a description" worth building before import + shortlist?** This is the central product bet. My reading of the evidence is that import and shortlist are cheaper and more certain; the compiler is more novel and more expensive. That is a judgement for the team, but it should be made explicitly.
5. **Weekend and out-of-hours support: now or never?** Extending the schema is cheap today. Every term that passes without it is data that cannot be recovered.
6. **Which ordering source owns ordinals after `present_response` is removed?** (Answer available: `discover_course_candidates.candidates[]`. Needs a decision.)
7. **Does the 1024px gate stay?** If yes, say so in the product copy and stop treating mobile as a bug. If no, it is a design project, not a fix.
8. **Do we keep `filter_catalog_results` and in-chat preview?** There is no usage data either way. Removing them is a bet, not a simplification.
9. **What closes the cost risk if access becomes `everyone`?** Today: per-user 30/hr, 80/day, and a prepaid DeepSeek balance. Is that sufficient for ~10,000 undergraduates?
10. **Is the Study Plan import in scope for V3 at all?** It implies a requirements/degree domain model the site does not have. If it is in scope, it is a separate discovery project before it is a feature.

---

## 13. Readiness verdict

**The codebase is ready for a V3 design discussion. The project is not ready for V3 implementation.**

Ready, and worth saying clearly:
- A coherent, tested, single baseline exists (`dev`, 2,593 passing tests, clean lint).
- The read-only boundary, quota system, telemetry, and access control are real and well-tested.
- The deterministic core (analysis, conflicts, ranking, preview diffs) is sound and reusable.
- Optimistic concurrency for plans already exists — the hardest part of "apply a proposal" is done.
- The preview tool already emits the diff data model V3's UI needs.
- The team's engineering discipline (typed failures, evidence-gated UI, bounded tools, honest compaction) is above average.

Not ready:
- `dev` does not pass its own typecheck; `main` does not contain V2; there is no tag, no proven deployment SHA.
- No live-model evaluation has run against the current baseline.
- The V3 spec contains one instruction that would silently regress a fixed P0 defect, and at least one factual misstatement about current behaviour.
- Two product gaps with the highest certain value — import and shortlist — are absent and are not in the spec.

**What must be decided before implementation planning:** items 1, 2, 4, 5, and 6 in §12. Everything else can be settled during design.

**What should probably happen first, regardless of V3's final shape:** make `dev` green, record what is deployed, and reconcile the current-term source. Those are days of work and they remove the largest source of uncertainty from every subsequent conversation.

---

## Appendix A — Evidence log

### A.1 Git commands (read-only)
`git branch -a -vv`, `git worktree list`, `git rev-list --left-right --count`, `git merge-base --is-ancestor` (all branches vs `dev`), `git ls-tree -r --name-only origin/main`, `git cat-file -e origin/main:<path>`, `git show origin/main:lib/assistant/tools.ts`, `git log --all -S draft_week`, `git log --all --oneline --simplify-by-decoration`, `git stash list`, `git for-each-ref --sort=-committerdate`.

### A.2 Tests executed
- `npx vitest run` → 293 files / 2,593 tests passed, exit 0, 26.3s.
- `npx eslint . --max-warnings=0` → exit 0.
- `npx tsc --noEmit` → **exit 1**; `tests/components/admin-assistant-settings.test.tsx(114,28)`.
- Targeted: `course-referent.test.ts` (42), `discussed-courses-discovery.test.ts` (1), `timetable-context.test.ts` (28) → 71 passed.

### A.3 Source read (principal)
`app/api/copilotkit/[[...slug]]/route.ts`, `app/api/assistant/access/route.ts`, `app/api/timetable/plans/route.ts`, `app/api/timetable/plans/[id]/route.ts`, `app/api/timetable/plans/[id]/share/route.ts`, `app/api/timetable/shares/[token]/route.ts`, `app/api/timetable/catalog/search/route.ts`, `app/timetable/page.tsx`, `app/layout.tsx`, `middleware.ts`,
`lib/assistant/{agent,config,model,prompt,tools,tool-schemas,settings,access,usage,limit-audit,presentation,course-referent,discussed-courses,visible-blocks,visible-blocks-context,timetable-context,timetable-previews,timetable-preview,timetable-tools,timetable-candidates,check-plan-conflicts,academic-facts,rating-semantics,rich-tools,catalog-tool-names,page-context,run-messages}.ts`,
`lib/assistant/discovery/{schema,discover,rank,constraints,sections,evidence,tool}.ts`, `lib/assistant/data/discovery.ts`,
`lib/timetable/{schema,store,analysis,conflicts,current-term,catalog-client,client,migrate-legacy-cart}.ts`, `lib/validation/timetable.ts`,
`lib/config/{app-config-core,offered-badge}.ts`, `lib/database/get-schedule-list.ts`,
`lib/mcp/{server,auth,parse-section-schedule}.ts`,
`components/assistant/{assistant-panel,assistant-chat,assistant-launcher,desktop-assistant-gate,use-timetable-context,use-catalog-results-tool,use-conflict-verification}.tsx`,
`components/timetable/{planner-provider,planner-sidebar,week-grid,section-list,plan-header,floating-planner}.tsx`, `components/timetable-schedule-card.tsx`,
`supabase/migrations/{20260921_timetable_plan,20260921_timetable_catalog_rpc,20261028_assistant_admin_ops}.sql`,
`wrangler.jsonc`, `.github/workflows/ci.yml`, `package.json`, `.env.example`.

### A.4 Documents read (as claims)
`docs/superpowers/specs/2026-11-08-what2reg-ai-v3-design.md` (untracked), `docs/superpowers/audits/2026-10-28-what2reg-ai-v2-implementation-reality-audit.md`, `docs/superpowers/verification/v2-product-acceptance.md`, `docs/superpowers/verification/2026-10-28-what2reg-ai-v2-product-experience-checkpoint.md`, `docs/ai-timetable-agent.md`, `docs/superpowers/specs/2026-09-24-next-web-ai-timetable-assistant-design.md`, `docs/preview-worker.md`, `docs/development-guide.md`, `evals/assistant/README.md`.

### A.5 External
`github.com/UMHelper/UM_Course_Timetable_Helper` cloned to a temporary directory (HEAD `da0c655`, 2023-08-10); `script.js` and `index.html` read. Not modified; not vendored.

### A.6 Not performed
No live-model calls. No app server, browser, or authenticated session. No database queries or mutations. No deployment or migration. No Git mutation of any kind. No dependency change. No secret values read or reproduced.

---

## Appendix B — Method and limitations

- **Method:** reconstruct Git truth first (because documentation had already been shown to mislead about worktrees and about what was merged), then read the request path end-to-end, then test the claims in the newest design document against the code, then run the deterministic suite, then assess product value against the two real enrolment workflows.
- **No completion percentage** is assigned. There is no agreed capability-weighted method, and milestone labels without a method are noise.
- **Chief limitation:** deployment and runtime are unverified. A source audit cannot prove the live product works, and this report does not claim it does.
- **Chief analytical finding:** the specification under discussion would regress a defect the team already fixed, because the thing it proposes to delete is secretly load-bearing for reference resolution (§6.3). Findings like this are the reason to compare documents against code rather than against each other.
- **Scope discipline:** this report stops at assessment. It does not implement, merge, deploy, or design V3 in detail. §11.4 deliberately offers an alternative *sequence*, not a specification.
