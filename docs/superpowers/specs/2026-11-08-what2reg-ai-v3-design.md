# What2Reg AI V3

Date: 2026-11-08

**Status:** Superseded design exploration (2026-12-12). Never approved or implemented. Kept as history only; it is not an implementation contract. Read the [V3 context audit](../audits/2026-11-15-what2reg-v3-architectural-context-audit.md) and the [independent architectural review](../audits/2026-12-12-what2reg-v3-independent-architectural-review.md) before reusing anything here. Known defects: removing `present_response` as written would break ordinal follow-ups (audit §6.3), and the planner does not yet read the current term from `app_config` (audit §4.2).

Behavior and timetable UI spec for week planning. The timetable keeps What2Reg’s current theme. This document is the contract. Implementation of that surface waits on this spec.

## Outcome

A student can finish with a weekly timetable they confirmed. Finding a course from reviews, and making the chat and the timetable reliable, serve that outcome.

All three paths are in scope:

- Start from an empty current-term timetable and get a full week from a description of what they need.
- Start from sections already on the week. The draft keeps those and fills only what they asked to add.
- Revise a current-term week: drop a course, avoid a time, or swap a section.

Adding and removing a section by hand still works when the assistant is unavailable.

## Product rules

- The assistant cannot add, remove, or replace saved sections. A saved week changes only when the student applies a proposal or saves it as a new timetable. Discard leaves the saved week unchanged.
- Student constraints are hard. A higher rating cannot place a section in a time they asked to avoid.
- Among sections that already fit, order uses the existing confidence-shrunk overall rating. A section with fewer than five reviews (`SMALL_REVIEW_SAMPLE`) is labeled weak evidence. The label does not by itself exclude it.
- One planning request returns at most three temporary candidates. They are not persisted proposals. The student switches among them on the timetable. Only the selected candidate becomes one open proposal for confirmation.
- A draft contains the courses the student named. If they also give a credit load and name a pool in that same request, the draft may add fitting courses from that pool until the next course would pass the target. The pool is a course type, code prefix, department, or topic. If they give a load and no pool, the assistant asks which area to fill and drafts nothing. It does not search the whole university and it does not invent a programme’s usual term.
- A named course or subject with no real, clash-free section that obeys the time limits refuses the whole draft. The reply names that course or subject. Failing to fill the rest of a credit target does not refuse the draft. The reply states the gap. Named courses are not removed to get under a target. If the compiled section list is the same as the saved week, the result is `nothing_to_change` and no candidate is shown.
- A plan holds one section per course. The compiler and manual add both follow that rule.
- The site has no official prerequisite, seat, exam-format, or workload data. Drafts do not treat review text as those rules.
- There is one assistant, on the existing CopilotKit route and agent id `default`. Course and review pages get Markdown answers from the existing read-only course tools. The timetable page is where `draft_week` may draft.

## Current term

The current term is `app_config.current_year` and `app_config.current_sem`. The catalogue already reads those columns. Creating a plan, migrating a legacy cart, choosing the active plan, loading plans for the planner, and `draft_week` use that same term.

`NEXT_PUBLIC_CURRENT_YEAR` and `NEXT_PUBLIC_CURRENT_SEM` do not choose a new plan or the active plan. The active plan is the plan stored for the `app_config` term. There is no fallback to the first plan in the store.

Older plans remain in the account. A draft against an older plan returns `wrong_term` and does not draft. Meetings already dropped from old plans because the schema rejected Saturday or Sunday cannot be reconstructed.

## Week data

The saved-plan schema, timetable context, conflict checks, analysis, common-free time, and the week component accept `MON` through `SUN`. `normalizeSchedule` keeps a Saturday or Sunday meeting. A stored class is part of clash detection.

The hour range of the week includes every stored meeting. It starts at 08:00 or earlier when a meeting starts earlier, and it ends at 20:00 or later when a meeting ends later. The grid draws Monday–Friday, 08:00–20:00, and adds a day or extends the hours only when a stored meeting needs it. A meeting outside the old Monday–Friday 08:00–20:00 window must not be stored and then hidden.

Incomplete meeting data is named. That week is not called clash-free.

## Architecture

`AssistantPanel` stays the single global CopilotKit provider. The tool list does not change with the pathname. `draft_week` is registered on every page.

Off `/timetable`, `draft_week` returns `open_timetable` and drafts nothing. On `/timetable`, it validates a small intent and runs a pure compiler. The intent fields are: courses to keep, courses to drop, subjects to add, times to avoid, an optional credit target, and an optional pool. The compiler receives the current sections, the current-term catalogue, and ratings. The model does not emit section lists and does not walk the catalogue.

`draft_week` does not write a plan. It does not call `present_response`. There is no `present_response` after this version.

Temporary candidates live in timetable page state. Selecting one stores a single open proposal in the browser for that plan: the full section list and the plan `revision` it was based on. There is no proposals table. A refresh of that browser still shows the open proposal.

Apply and Save as a new timetable go through the existing plan mutation and send `baseRevision`. Apply replaces the active plan’s section list with the proposal’s list. Save as a new timetable creates another plan for the current `app_config` term, leaves the original plan unchanged, and makes the new plan the active plan for that term. A second apply of a proposal that already applied is a success and does not duplicate sections. If the plan revision no longer matches `baseRevision`, Apply and Save as a new timetable are refused. Discard deletes the proposal and leaves the saved week unchanged. The proposal belongs to the active plan in the signed-in planner store. It has no separate server owner.

While a proposal is open, manual add, manual remove, and a new draft wait. Clearing temporary candidates before a selection writes nothing and does not create a proposal.

Search, add, and remove on the timetable keep working when the model is unavailable, provided no proposal is open. The chat says the assistant is unavailable and does not draft.

The course-page prompt rule that a credit target is enough, and that the model should not ask for a subject first, stays for research answers. It does not apply to `draft_week`. A week-building request uses `draft_week` only.

If a course-page answer starts drafting a week, split planning into a timetable-only chat. The compiler, candidate state, and confirm actions must not depend on the chat shell, so that split is a prompt and routing change.

## Chat

Replies are Markdown: short paragraphs, lists, a small table when a comparison needs one, and links to course, review, and timetable pages.

Remove `present_response`, `planRichBlocks`, the course, section, catalog, recommendation, and timetable-preview renderers, `preview_timetable`, and `filter_catalog_results`. Catalog filtering stays on the catalog page. `check_plan_conflicts` stays. Its answer is Markdown.

“Show my week” opens the timetable page. A single-section clash question is answered from `check_plan_conflicts`. Combined week-building is `draft_week` on the timetable.

“The second option” and the other ordinals resolve from the order of the latest successful discovery result or `draft_week` result, including when the prose lists them differently. The prompt requires the reply to follow that order. Ordinals do not depend on a mounted card.

The existing desktop gate at 1024px stays. Below that width the assistant is absent, including on the timetable. The timetable page states that the planning chat is available on a wider window.

## Failures

`draft_week` returns one of these, and the reply says it in ordinary language without inventing a week:

| Result | Meaning |
|---|---|
| `open_timetable` | The student is not on the timetable. Draft nothing. Course questions on the current page still get an answer. |
| `no_plan` | No plan exists for the current term. The model does not create one. |
| `loading` or `unavailable` | The timetable could not be read. This is not an empty week. |
| `wrong_term` | The open plan is not the `app_config` term. |
| `needs_pool` | A credit target was given with no pool. Ask which area. Draft nothing. |
| `no_legal_section` | A named course has no legal section. Name it. Show no candidate. |
| `nothing_to_change` | The request matches the saved week. |
| `invalid_request` | The intent names a course or section the catalogue does not have. |
| `temporarily_unavailable` | The catalogue or ratings could not be read. |

A credit target the named courses already meet is still a candidate. The reply says nothing extra was added. A pool that cannot close the remaining credits is still a candidate. The reply states the gap.

If the sync outbox reports a conflict, the page shows that conflict and does not report Apply as saved.

## Confirmation checks

Before Apply or Save as a new timetable, re-check that every section is a real current-term offering and that the section list has no time clash, including Saturday and Sunday. Failure refuses the write and names the reason. The check order is: the proposal exists for the active plan, it is not already applied, it is not discarded, the revision matches, the re-check passes, then apply or save-as-new.

## Timetable UI

The timetable uses What2Reg’s current brand color, cards, type, and assistant dock. It does not take TermPilot’s palette, three-column editor, plan gallery, or bottom section inspector. There is no new motion system. Preview and proposal state stay out of the timetable store.

### Page

The signed-out prompt stays. With no plan for the current term, the page offers Create timetable for the `app_config` term. The model does not create that plan.

With a plan, the page keeps the plan header, the section count, the credit total, and the conflict count. Search stays on the left. The section list and the week stay on the right. The section list is the text version of the saved week and the place a saved section is removed. The plan switcher, rename, share, and compare stay. Delete confirms through the existing dialog.

Search prefers its current column and may shrink while a section row stays readable. The week keeps its current minimum width. When the assistant is open and the two no longer fit side by side, search collapses to a control that opens the same search over the week. Escape closes that overlay when no section preview is fixed. A fixed preview takes the first Escape. A second Escape closes the overlay.

The floating planner on other pages shows the saved week only. It does not show candidates, a fixed preview, or the proposal bar.

Below 1024px the assistant is not mounted. The timetable is the manual planner, and the page states that the planning chat is available on a wider window.

### Search and manual add

Course search, instructor search, and the faculty and department filters stay. A course result stays in the list and expands to its sections. A section row shows the instructor, the meetings, and its fit against the saved week. Already added means this section is saved. Otherwise the row shows Replaces when another section of that course is saved, and Overlaps, naming each saved section it clashes with. Both can show. Otherwise the row shows Fits. Fit is not calculated against a candidate.

A section with no meetings says so and draws no block. The row does not show a rating or a review count. Those stay on the course page.

Pointer over a row draws a dotted block on the week, labeled Preview. Click or Enter fixes that preview. Pointer over another row previews that row, and leaving it returns to the fixed section. Arrow keys move through the expanded course’s sections when focus is not in a field. A second click, or Escape, releases the preview. Add on the row saves immediately, including an overlap or a replacement. Nothing under the list repeats the row.

On a course or review page, Add saves immediately. That page has no week preview.

A hand edit is allowed while temporary candidates are showing and no proposal is open. The edit writes the saved week and clears the candidates. It does not create a proposal. Remove applies only to a saved section. A block that exists only on a candidate leaves by Clear, by switching candidate, or by Discard after it is the proposal.

While a proposal is open, preview, add, remove, and a new draft wait. The page says so.

### Week picture

A normal week is Monday–Friday, 08:00–20:00. A stored Saturday or Sunday meeting adds that day. A stored meeting earlier than 08:00 or later than 20:00 extends the hours. An empty weekend adds no column.

Saved blocks stay solid. Preview is dotted and labeled Preview. A candidate or an open proposal is a diff against the saved week:

- In both: solid.
- In the candidate only: dashed, labeled Added.
- In the saved week only: still drawn, labeled Leaving.

An overlap uses the existing destructive mark and a text label. A section with fewer than five reviews is labeled weak evidence on that candidate or proposal. The label does not remove it. The week shows one candidate diff at a time. A dotted preview may be drawn on top of that diff and is not part of the candidate.

### Candidates and confirmation

The chat stays Markdown in the existing assistant. It does not draw a week, a course card, or a section card. Candidates are drawn only on the timetable, in the tool result’s order. The switcher uses that order, so “the second option” and the second switch position are the same candidate.

Before a candidate is selected, the week shows the switcher, Clear, and Use this option. Clear drops the candidates and shows the saved week. A refresh drops unselected candidates. Use this option stores that candidate as the one open proposal.

The switcher then becomes Apply, Save as a new timetable, and Discard. The bar states the change, including courses added, courses leaving, and a remaining credit gap when a requested load was not met. Discard deletes the proposal and shows the saved week. A refresh keeps the open proposal and this bar.

Apply and Save as a new timetable follow the confirmation checks. When the revision no longer matches, or the re-check fails, both writes are refused and the bar names the reason. Discard still works. A sync conflict is shown on the page, and Apply is not reported as saved. A second apply of a proposal that already applied is a success and does not duplicate sections.

### Failure pictures

The page does not invent a week for a failed draft.

- `no_plan`: the create-timetable prompt. No candidates.
- `loading` or `unavailable`: the page says the timetable could not be read. It does not present an empty week.
- `wrong_term`: the page says this plan is not the current term. No candidates.
- `needs_pool`, `no_legal_section`, `nothing_to_change`, `invalid_request`, and `temporarily_unavailable`: no candidates. The chat says the failure in ordinary language.
- `open_timetable`: no candidates. The reply directs the student to the timetable.
- Assistant unavailable, and no proposal open: search, preview, add, and remove work. The chat says the assistant is unavailable.

## Tests

No model:

- Named course with no fitting section returns `no_legal_section` and names the course. An avoid range is never broken by a higher rating.
- A credit target plus a pool adds only from that pool and stops before the next course would pass the target. A credit target with no pool returns `needs_pool`.
- At most three candidates. Each alternative differs by at least one section. A chosen section with fewer than five reviews is marked weak evidence.
- Saturday, Sunday, and a meeting ending after 20:00 are stored and included in clash checks.
- New plans and the active plan use `app_config`, not `NEXT_PUBLIC_CURRENT_YEAR` or `NEXT_PUBLIC_CURRENT_SEM`. A draft on an older plan returns `wrong_term`.
- Apply writes the proposal’s section list once. A second apply does not duplicate sections. A newer revision refuses Apply and Save as a new timetable. Discard leaves the saved sections. Save as a new timetable leaves the original. Manual add is blocked while a proposal is open and works when no proposal is open.

Scripted model:

- Off the timetable, `draft_week` returns `open_timetable` and no candidate is stored.
- On the timetable, the reply is Markdown and the candidates are the tool’s section lists.
- `present_response`, `preview_timetable`, and `filter_catalog_results` are not registered. A course question still receives a Markdown answer from the course tools.
- “The second option” resolves from the latest discovery or `draft_week` order.

Timetable UI:

- Hover previews a section and writes nothing. Click or Enter fixes the preview. Add writes one section. A second click or Escape releases the preview without writing.
- A candidate diff keeps shared sections solid, draws added sections dashed and labeled Added, and keeps removed sections visible and labeled Leaving.
- Clear before selection writes nothing. Add or remove before selection writes the saved week and clears the candidates.
- Use this option opens one proposal. While it is open, preview, add, remove, and a new draft do not run. Discard restores the saved sections.
- A Saturday meeting adds a Saturday column. A Monday–Friday week with no weekend meeting does not.
- Below 1024px the assistant is not mounted, and the manual planner can still add a section.

## Out of scope

- A new visual theme, a three-column timetable editor, a plan gallery, a search inspector, ratings on timetable search rows, and a change to the 1024px assistant gate.
- A second assistant or a second CopilotKit route, unless course-page answers start drafting weeks.
- A proposals table, a degree audit, prerequisite enforcement, seat checks, and an optimizer beyond the ranked candidates above.
- Recovering weekend meetings already dropped from saved plans.
