# What2Reg V3 — Independent Architectural Review

**Date:** 2026-12-12
**Type:** Product and system architecture review. No code, config, or deployment was changed.
**Baseline examined:** `dev` @ `c28718d` (unchanged since the [V3 context audit](2026-11-15-what2reg-v3-architectural-context-audit.md)).
**Inputs:** the V3 context audit, the superseded [2026-11-08 V3 spec](../specs/2026-11-08-what2reg-ai-v3-design.md), the repository, and the team's notes on pre-enrolment, add/drop, and TermPilot.

This records one reviewer's perspective from three exchanges with the team, with corrections from later rounds folded in. It is input to brainstorming, not a set of decisions.

---

## 1. Summary

The direction is mostly sound but aimed at the wrong layer. The largest gaps in the student journey are website gaps: no shortlist, no way to get an existing timetable in, weekend meetings silently dropped, and two sources for the current term. None of those is an AI problem.

The most consequential fact is not architectural: no AI assistant has been available to real students. V1 through V2.3.5 were designed and evaluated without real student behaviour. A substantial "AI V3" is not justified yet. Release what exists, build the missing planning features as website capabilities the assistant can also use, and keep AI changes small until usage evidence exists.

## 2. Findings

### 2.1 Evidence before design

- `main` lacks discovery, the presentation system, preview, referents, and telemetry. `dev` is 201 commits ahead, CI runs only on `main` and pull requests, and `tsc --noEmit` fails on `dev`.
- The team has confirmed that no assistant is currently available to students. Every assumption about chat usage is untested: whether students open it, what they ask, whether rich cards help, how often they use ordinals.
- Content-free usage telemetry and GA4 already exist. One enrolment window with real users would yield more design-relevant evidence than further specification.

### 2.2 Investment is lopsided

Assistant source is about 16,200 lines (`lib/assistant`, `components/assistant`, excluding tests). The planner it serves is about 2,700 lines (`lib/timetable`, `components/timetable`). Every high-value gap the audit found is on the website side. The initiative is better framed as a planning-workflow release with a small AI increment.

### 2.3 Capabilities at the centre, not the assistant

The original diagram routed everything through AI. The proposed inversion puts shared capabilities at the centre, with web pages, the assistant, and the iOS app as peer clients.

```mermaid
flowchart TD
    S["Student"] --> UI["Website pages"]
    S --> AI["Assistant"]
    S --> IOS["iOS app"]
    UI --> CAP
    AI --> CAP
    IOS -.-> CAP
    subgraph CAP["What2Reg capabilities"]
        CAT["Catalogue, ratings, reviews"]
        SL["Shortlist"]
        PLAN["Plans and revisions"]
        CHK["Fit, clash and combination checks"]
    end
    IN["Paste / import"] --> SL
    IN --> PLAN
```

**Principle (refined in discussion):** no state change, validation, or domain calculation exists only behind the assistant. Synthesis, explanation, and qualitative comparison are the assistant's own value and need no UI equivalent.

**The principle already flags two existing features.** Constraint-based discovery and pre-add timetable preview/fit checks are reachable only through chat. Students on phones, on iOS, or with the assistant off cannot use the strongest engine in the product. Brainstorming should decide whether the principle applies retroactively, for example a conventional discovery interface, or only to new capabilities.

**iOS is a third client.** `verifyIOSRequest` guards the catalogue, course, professor, comment, and statistics APIs. It does not cover timetable APIs. A shortlist built as a shared server capability could later reach phones without changing the assistant's 1024px gate.

### 2.4 "Academic context" is three different things

| Context | Lifetime | Difficulty |
|---|---|---|
| This term's assigned timetable | One term, maps to sections | Medium; section resolution mostly exists |
| Study plan, completed courses, requirements | Multi-year | High; needs a requirements model the site lacks |
| Preferences ("no 8:30", "light Friday") | Per conversation, possibly recurring | Low |

- Importing completed courses without a degree audit is a reasonable middle ground. Requirement categories are where it becomes a degree audit, so draw that line explicitly.
- Privacy: pasted ISW pages can contain student ID, name, and grades, and the only model is DeepSeek's hosted API. Decide what may leave the browser before designing import. Prefer client-side redaction so only course codes reach the server.
- A model can extract codes from messy text more robustly than the 2023 regular expressions. Keep the sequence: extract, deterministically validate against real offerings, student confirms. UM codes are regular enough that a plain "paste anything, we find the codes" box may suffice.
- An assigned timetable is about 5–7 sections. A fast bulk-add may deliver most of import's value. Size effort to actual friction.
- Any persisted preference that shapes results must be visible and editable.

### 2.5 Course selection versus section arrangement

Much of TermPilot's difficulty plausibly came from choosing *which courses* to take, which needs requirements and preference knowledge the site does not have. Arranging *sections* for courses the student already chose is small, deterministic, and well understood. "Shortlist → combinations that fit" may be the bridge from discovery to a timetable, with no model required.

Caveats:
- It only works once section times are published and imported. It is useful in the window between schedule release and registration, which may be short.
- Keep preferences as hard filters plus one or two transparent sort orders. A weighted preference scorer brings back TermPilot-style complexity.

### 2.6 Add/drop has a ceiling

- Seat availability is the real constraint and the site has no seat data. What2Reg can answer "what fits and how is it rated," not "what can I get into." Design for quick comparison of alternatives, not recommendations.
- Add/drop students are plausibly on phones, and the assistant is absent below 1024px. Either revisit the gate or accept that add/drop AI is desktop-only.
- Which students receive an assigned timetable needs confirmation.

### 2.7 AI-proposed changes: lighter than the old spec

The old spec's proposal lifecycle (temporary candidates, open proposal persisted per browser, Apply / Save as new / Discard, manual edits blocked while open, idempotent re-apply) is heavy for a scratchpad. Manual adds already save immediately.

Working direction from discussion, a hybrid with a mechanical boundary:
- **Single-section replacement:** apply directly with one-step undo. The manual planner already replaces same-course sections.
- **Multi-section change:** create a new plan using existing multi-plan support. The assistant may create plans but never mutate existing ones, which is as easy to enforce as today's read-only tool allowlist.
- **Shortlist changes:** direct, visible, undoable.
- The boundary between small and large is decided by code, not by the model.
- Keep the Added/Leaving diff view; `preview_timetable` already produces its data.

### 2.8 Generative UI: freeze, do not rip out

- Ordinals depend on `present_response` arguments (audit §6.3; `activePresent` in `presentation.ts`).
- **Correction from discussion:** ordinals must follow the order the student actually saw. Reading order from discovery results, as the audit suggested, only works if the reply lists courses in that order, which the model does not guarantee. That is the job `present_response` currently does. When this is changed, the visible list should be built from tool results rather than the model's prose.
- Add no new card types. New features display on website pages; chat explains and links. Remove renderers and `filter_catalog_results` only when telemetry shows they are unused.

### 2.9 Scope of "general-purpose"

Agreed meaning: general-purpose within What2Reg's academic domain. The operational risk is growth in per-turn context (nine injected contexts today), prompt and tool-description length on a Flash model with an 8-step cap, and overlapping tools (three answer "will this fit?"). Open-ended questions should be answered with existing general tools, not a new tool per question type. As context grows, consider pushing only a small summary each turn and letting tools fetch details.

The public read-only MCP server (on `main`) already lets students use ChatGPT or Claude over What2Reg data at their own model cost. It is complementary rather than a replacement, but it weakens the case for a broad in-house assistant.

## 3. Facts established after the first review

| Fact | Source |
|---|---|
| No AI assistant is available to students in production. Whether V1 code is deployed with access `off` or not deployed is unresolved. | Team |
| Assistant access modes are `off`, `testers` (up to 200), `everyone`, on both `main` and `dev`. Controlled rollout needs no new infrastructure. | `lib/assistant/access-mode.ts` |
| Section/schedule data arrives by manual admin Excel upload (`app/admin/update`, `lib/update/excel.ts`), supplemented by the UM Open Data API. The nightly `sync-um` job syncs the course catalogue only. | Team; source |
| What2Reg alone knows whether a schedule is "not yet published by UM" or "not yet imported." Data freshness is something both website and assistant must communicate. | Inference |
| `/api/version` is an iOS app version check; it does not identify the deployed web build. | `app/api/version/route.ts` |
| UM pre-enrolment is in April/October, schedules release late July / mid-December, add/drop is 4 working days before classes plus the first 8 working days. Tentative AY2026/27 almanac lists 2027-01-04 as the first day of Semester 2 classes. | Reported from the UM Registry handbook and almanac; not independently verified here |

## 4. Calendar implications

If the reported dates hold, the Semester 2 add/drop window opens around the last week of December 2026 and runs to mid-January 2027.

- Only small, low-risk changes can reach students for this add/drop. The realistic candidates are the existing assistant to a tester group, or nothing new.
- The current-term split (planner uses build-time env, catalogue and assistant use `app_config`) is a deadline at the January rollover.
- April 2027 pre-enrolment is the natural target for a shortlist and discovery improvements.
- July/August 2027 schedule release is the first real test for section arrangement and timetable import.
- V3 should not be one indivisible release.

## 5. Preserve, fix, defer

**Preserve:** deterministic domain logic in TypeScript with language in the model; read-only by construction, extended only through narrow, separately tested write rules; typed failure outcomes; local-first planner with `baseRevision`/409; pre-computed timetable digest; data layer shared with MCP; one assistant on one route.

**Fix regardless of V3:** one source for the current term; weekend support in plan storage; CI on `dev` and release tags; the typecheck failure; a global AI spending backstop before any `everyone` rollout.

**Defer until evidence exists:** a proposal state machine; a study-plan parser or degree audit; AI course selection; more per-turn context; new card types.

## 6. Open questions for brainstorming

1. What, if anything, reaches students for the December 2026 / January 2027 add/drop?
2. Is V1 deployed with access `off`, or not deployed at all?
3. Exact add/drop and pre-enrolment dates, and when What2Reg imports section data relative to UM's release.
4. Which students receive an assigned timetable?
5. Does the principle apply retroactively, giving discovery and pre-add preview a conventional interface?
6. What may the assistant write directly, and where exactly is the small/large boundary?
7. What personal academic data may be sent to DeepSeek?
8. Does the 1024px assistant gate stay, given add/drop on phones?
9. Is completed-course import in scope, and where is the line before requirement auditing?
10. Who maintains this after current contributors leave, and how much AI surface does that justify?
