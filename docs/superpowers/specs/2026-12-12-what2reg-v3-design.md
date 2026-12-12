# What2Reg V3 — Timetable Import and Approved AI Edits

**Date:** 2026-12-12
**Status:** Design approved in brainstorming; awaiting written-spec review. Not yet planned or implemented.
**Baseline:** `dev` @ `245610b`
**Supersedes:** [2026-11-08 V3 design](2026-11-08-what2reg-ai-v3-design.md) (historical only).
**Inputs:** [V3 context audit](../audits/2026-11-15-what2reg-v3-architectural-context-audit.md), [independent architectural review](../audits/2026-12-12-what2reg-v3-independent-architectural-review.md), the UMHelper org direction (2026-11-15), and the brainstorming session of 2026-12-12.

## 1. Why V3

The UMHelper org direction for the assistant: timetable editing sits at the same level as the data-fetching APIs, both are exposed to the AI, and usage emerges from how students interact with it rather than from preset scenarios. A chat that only recommends courses was judged too generic. The connection between the assistant and the timetable is reading the student's existing timetable.

Students use What2Reg in two registration periods:

- **Pre-enrolment** (April / October): choose which courses to take. Reviews and discovery serve this today.
- **Add/drop**: change a timetable Registry already assigned. What2Reg cannot see that timetable, and the assistant cannot change a plan.

V3 closes the add/drop gap: students import their assigned timetable, and the assistant can propose changes to it that the student approves.

### Architectural principle

What2Reg owns capabilities; the website and the assistant are both clients of them. No state change or validation exists only behind the assistant. Synthesis, explanation, and qualitative comparison are the assistant's own value and need no UI equivalent.

## 2. Calendar

| Window | Dates | Source |
|---|---|---|
| Semester 2 add/drop | 18 Dec 2026 16:00 – 13 Jan 2027 10:00, 12 daily batch rounds, results 16:00 daily | [UM Registry, Course Add/Drop](https://reg.um.edu.mo/current-students/enrolment-and-examinations/course-enrolment/course-add-drop/) |
| Semester 2 classes start | 4 Jan 2027 | [UM Registry, Important Dates](https://reg.um.edu.mo/current-students/important-dates/) |
| Next pre-enrolment | expected April 2027 | Registry pattern (April / October) |

Release target: all students by about 28 Dec 2026 (round 3), latest 4 Jan 2027. See §9.

## 3. Scope

### In this release

1. Timetable import: paste SI WEB timetable text on the timetable page or into chat.
2. One proposal mechanism, `propose_timetable_change`, with an approval card. Both import and AI edits use it.
3. Weekend meetings stored, drawn, and clash-checked.
4. One current term, read from `app_config`, for the planner and the catalogue.
5. The existing assistant capabilities, with prompts tuned for add/drop.
6. Release gates in §9.

### After this release (February–March, for April pre-enrolment)

Shortlist; a website discovery page; study plan and completed-course import; section arrangement; generative UI cleanup (`present_response` and existing cards stay frozen in this release); an assistant on phones (the 1024px gate stays).

### Not planned

A proposals table, a degree audit, prerequisite or seat checks, a whole-week generator (`draft_week`), a global spending cap beyond existing limits.

## 4. Decisions

| Decision | Choice |
|---|---|
| How an AI edit becomes real | The student approves a diff card. Nothing is saved before approval. |
| Edit tool shape | One `propose_timetable_change` tool, evolved from `preview_timetable`. Any list of add/remove/replace operations produces one card. |
| Where approvals write | Through the browser planner store, the same operations manual edits use. No new server write endpoint. |
| Import source | Select-all text from myUM / UM App → SI WEB → Timetable. |
| Personal data in pastes | Positive extraction in the browser: only course-code/section pairs are kept. Raw text is never stored or sent to the server or DeepSeek. |
| Import into a plan with sections | The card offers Replace, Merge, and New plan; Replace is the default. |
| No semester 2 plan | The proposal is computed against an empty week; approving creates the plan. |
| Spending control | Existing per-user quotas, conversation caps, the access kill switch, and the prepaid DeepSeek balance. |
| Release | All students together, gated by §9 criteria. |

## 5. Architecture

```mermaid
flowchart TD
    PastePage["Paste on timetable page"] --> Extract["Browser: extract code-section pairs"]
    PasteChat["Paste into chat"] --> Extract
    Extract --> Resolve["resolveImportPairs (server)"]
    Chat["Student asks assistant"] --> Model["DeepSeek Flash"]
    Model --> Propose["propose_timetable_change (server, no writes)"]
    Resolve --> Propose
    Propose --> Card["ProposalCard: Added / Leaving / clashes"]
    Card -->|Approve| Store["Planner store operations"]
    Store --> Sync["Outbox → plans API (baseRevision, 409)"]
```

Rules:

- `propose_timetable_change` never writes. It computes a diff against the active plan's current version.
- Pasted import pairs reach the tool through agent context, filled by the same middleware path as the timetable digest. The model triggers an import with `{ source: "pasted_import" }` and never carries the pairs in its arguments.
- Every proposal carries the plan version it was computed against. Approving a proposal whose version no longer matches is refused as stale.
- There is no re-check against the live catalogue at approval time. The revision check covers the real risk.
- `ProposalCard` is a timetable component. The assistant's tool renderer only mounts it, so no file under `lib/assistant` or `components/assistant` calls a planner write operation, and `tests/assistant/read-only-planner.test.ts` passes unchanged.

## 6. Data and domain changes

### 6.1 Weekend meetings

- `lib/timetable/schema.ts` exports one `WEEKDAYS` list, `MON`–`SUN`. These import it instead of defining their own:
  - `lib/timetable/analysis.ts`
  - `lib/timetable/common-free.ts`
  - `components/timetable/week-grid.tsx`
  - `components/assistant/timetable-preview-tool-render.tsx`
  - the schedule schema in `lib/assistant/timetable-context.ts`
- `schemaVersion` stays 1. The change only adds allowed values; existing plans stay valid.
- The week grid adds a Saturday or Sunday column only when a stored meeting falls on that day. It extends beyond 08:00–20:00 only when a stored meeting needs it.
- Discovery no longer marks Saturday sections as unsupported by the planner.
- The two section-to-`PlanSection` builders (`lib/assistant/discovery/sections.ts` and `lib/assistant/timetable-candidates.ts`) merge into one shared builder.
- Weekend meetings already dropped from old plans are not recovered.

### 6.2 Current term

- `GET /api/timetable/plans` reads `getAppConfig()` and returns `currentTerm` with the plan list. With no `year` parameter it lists that term. The planner caches the term in its local store. The term is not read in the root layout, because statically generated pages would freeze it at build time.
- `plannerCurrentTerm()` and `NEXT_PUBLIC_CURRENT_YEAR` / `NEXT_PUBLIC_CURRENT_SEM` are removed. These consumers read the planner's term:
  - `app/timetable/page.tsx`
  - `components/timetable/planner-provider.tsx`
  - `components/timetable/planner-sidebar.tsx`
  - `components/timetable-schedule-card.tsx`
  - `components/assistant/use-timetable-context.tsx`
- The active plan is the plan for that term. The fallback to `Object.values(store.plans)[0]` is removed.
- A term rollover is an admin change to `app_config`; no rebuild.

### 6.3 Import extraction

- A pure browser function extracts `{ courseCode, section }` pairs with the legacy pattern from `UM_Course_Timetable_Helper` `match_course()`: four letters, three or four digits, optional section in parentheses.
- Only matches are kept; duplicates are removed. Everything else in the pasted text is discarded.
- The pattern is verified against a real, redacted SI WEB paste before implementation is considered done (§10).

### 6.4 Import resolution

`resolveImportPairs(pairs, term)` runs on the server:

- Maps old course codes to current ones through the existing course-equivalence data (`lib/database/course-equivalences`).
- Returns:
  - `resolved`: `PlanSection[]` built by the shared builder (§6.1)
  - `notOffered`: pairs whose course or section is not offered this term
  - `noMeetingTimes`: resolved sections without schedules, flagged
- The timetable page reaches it through authenticated `POST /api/timetable/import`, which accepts only pairs (bounded to the 30-section plan limit). The assistant tool calls it directly.

### 6.5 Proposals

`computeProposal(plan, operations, mode)` in `lib/timetable/proposal.ts` is pure.

- **Operations:**
  - `add` (course, section)
  - `remove` (course)
  - `replace` (course, new section)
  - an import section list
- **Modes, for imports only:**
  - `replace`: the plan becomes the import
  - `merge`: add imported sections, replacing same-course sections, and keep the rest
  - `new_plan`
- **Output:**
  - sections tagged `saved` / `added` / `leaving`
  - conflicts with overlap windows, including weekends
  - unresolved operations with reasons
  - the base plan version
- It enforces one section per course and the 30-section plan limit. Exceeding the limit refuses the proposal with that reason.

## 7. Assistant changes

### 7.1 `propose_timetable_change`

- Replaces `preview_timetable`. Rename through the existing `PREVIEW_TIMETABLE_TOOL_NAME` constant so its consumers follow:
  - `rich-tools.ts`
  - `catalog-research.ts`
  - `visible-blocks.ts`
  - `tool-activity.ts`
  - `timetable-scenario.ts`
  - `timetable-previews.ts`
  - `tools.ts`
  - the renderer
- **The result schema is extended additively.** Existing fields keep their names and meanings so `parseTimetablePreviewResult` and every consumer above keep working. New fields: the base plan version, `leaving` tags, unresolved operations, and import mode support.
- The current limit of three added sections is raised to the plan limit.
- Typed outcomes are kept: `invalid_request`, `not_found`, `temporarily_unavailable`, `no_timetable`, `term_mismatch`.
- `check_plan_conflicts` and discovery's no-clash filter are unchanged. `present_response`, ordinal resolution, `filter_catalog_results`, and existing cards are unchanged.

### 7.2 Paste into chat

- The chat composer intercepts a paste event whose text has at least 3 lines and at least 2 code/section pairs. The browser runs the extractor immediately.
- The raw text never enters the message box. A removable chip appears: "Timetable detected: N sections."
- On send, the pairs travel as agent context. The model calls the tool with `{ source: "pasted_import" }`.
- Short typed messages are not intercepted.

### 7.3 Prompt

- Add/drop guidance: when a student's request failed, look for alternatives with discovery's no-clash filter, then propose a change.
- Honesty rule: What2Reg has no seat or quota data; never imply a course or section can be obtained.
- Proposals must go through `propose_timetable_change`; the assistant never states that a change was saved until the card reports it.

## 8. User interface

### 8.1 `ProposalCard` (`components/timetable/proposal-card.tsx`)

Shows the diff (Added, Leaving, unchanged), clashes, unresolved items, and "no meeting times" labels.

- **Actions:** Approve and Reject. For imports into a plan with sections, a Replace / Merge / New plan switch, default Replace; switching recomputes the diff in the browser.
- **States:**
  - `pending`
  - `saving`
  - `saved`
  - `sync_conflict` (the planner's existing keep-local / use-server choice)
  - `rejected`
  - `stale` ("Your plan changed. Ask again.")
- Two pending proposals built on the same version: approving one makes the other stale.

### 8.2 Timetable page import

- An "Import from SI WEB" button in the plan header. It is shown prominently when the semester 2 plan is empty or missing.
- The dialog gives instructions (myUM → SI WEB → Timetable, Ctrl+A, Ctrl+C, paste) and a paste area.
- On paste, the dialog shows "N sections detected", or "No courses found — check that the whole page was copied."
- Preview calls `POST /api/timetable/import` and shows `ProposalCard`. Approve writes through the planner store.
- Works without the assistant and at any width where the student can paste.

### 8.3 Unchanged

Manual search and add, remove, multiple plans, share, compare, the floating planner, and the 1024px assistant gate.

## 9. Errors and release

### 9.1 Failure handling

| Situation | Behaviour |
|---|---|
| Paste with no pairs | "No courses found"; nothing sent |
| Course or section not offered this term | Listed on the card; not added |
| Section without meeting times | Added and labelled |
| Catalogue unreachable | `temporarily_unavailable`; no card |
| Planner loading or unreadable | `no_timetable`; never treated as an empty week |
| Plan limit exceeded | Proposal refused with the reason |
| Version mismatch on approve | `stale` |
| Offline on approve | Saved locally and queued (existing outbox) |
| 409 on sync | Existing conflict choice |
| DeepSeek timeout or empty balance | Chat says the assistant is unavailable; import, planner, and website unaffected |

### 9.2 Release sequence

1. Fix `tests/components/admin-assistant-settings.test.tsx` typecheck; run CI on pushes to `dev`.
2. Complete the work on `dev` (aim: 22 Dec). Merge `dev` to `main` with assistant access `off`; deploy; tag the release.
3. Upload semester 2 sections; set `app_config` to semester 2.
4. Smoke-test in production with the team as testers:
   - import, approve, and a weekend class
   - access switched to `off` takes effect
   - a clean failure when the model is unavailable
5. Run the live evaluation (§10). Switch access to `everyone`.

**Fallback:** if the assistant side is not ready by 4 Jan 2027, release the website parts (term, weekend, page import) with the assistant `off`.

## 10. Testing

### Without a model

- **Extractor:** fixtures from a real redacted SI WEB paste and the 2023 legacy format. Asserts that no non-matching text survives.
- **`resolveImportPairs`:** old code equivalents, not offered, no meeting times.
- **`computeProposal`:**
  - Replace, Merge, and New plan
  - weekend clashes
  - one section per course
  - the plan limit
  - version
- **Weekend support:** a Saturday meeting survives `normalizeSchedule`, appears in analysis and conflicts, and adds a grid column. A Monday–Friday week adds none.
- **Term:** new plans and the active plan use the `app_config` term; no plan from another term is selected.

### Components

- **`ProposalCard`:** every state; the mode switch recomputes the diff.
- **Chat paste interception:** raw text never appears in a sent message.
- **Import dialog:** detected, none found, and preview.
- `tests/assistant/read-only-planner.test.ts` passes unchanged.

### Scripted model

- A tool call mounts `ProposalCard`.
- `pasted_import` reads pairs from context, not from arguments.
- Existing preview-history, scenario, and visible-block tests pass against the renamed tool.

### Live evaluation

- 10–15 add/drop and pre-enrolment scenarios: import, "my request failed, what else fits", section swap, course comparison.
- The grader checks that tool calls succeeded, not only that they were made.

### Manual

A desktop walkthrough in production with a real paste.

## 11. Open items

- A real, redacted SI WEB timetable paste is needed to confirm the extraction pattern and to build fixtures.
- Confirm when semester 2 section data will be uploaded to What2Reg relative to the release sequence.
- Check the chat interception threshold (§7.2) against the real paste sample.
