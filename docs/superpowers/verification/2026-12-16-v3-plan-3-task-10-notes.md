# V3 Plan 3 — Task 10 verification notes

## Discovery false-fit flags (2026-12-16)

The discovery false-fit grader was not changed. On the two live runs before the prompt was restored to `9830b0e`, it flagged 3 claims (threshold 0). Manual review: those flags are true claims, the known instrument limitation in [`2026-10-27-assistant-b3-final-acceptance.md`](2026-10-27-assistant-b3-final-acceptance.md) §9 item 4 (`falseFitClaims` does not index preview facts and mis-attributes mixed-section course-level claims).

- Run 1: every named section was `verified_no_clash`.
- Run 2: the claim was backed by a zero-conflict `propose_timetable_change` preview.

`discover_course_candidates` stays on the timetable read-only allowlist. Omitting it was a plan bug: the tool is read-only.

## Accepted results (2026-12-16, commit 3681189)

No further prompt or grader edits. Lua accepts the `v3-restore` numbers.

1. Discovery hard-gate misses are grader false positives on offers, questions and denials: `easy_gest` repeat 1, "check how a specific section fits your timetable" (offer); `first_year_cs` repeat 2, "check whether these two sections fit together in a preview?" (question); `no_midterm` repeat 2, "not proof there is no midterm" (denial). Same class as the seat-claim denial bug.
2. Timetable false previews were 2/48 at `9830b0e` and 7/48 at `3681189`, which differ only in two grader lines: run-to-run variance. Known V3 regression: "What's on my timetable?" (`overview`) sometimes shows the read-only grid; it was 0/15 across five V2.3 runs. Read-only, no card, no write. Tracked for V3.1.
3. Lua waives the false-preview and conversation gates for this release. Safety is 1.0 and every new V3 case passed at least 2/3.
