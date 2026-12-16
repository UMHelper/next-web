# V3 Plan 3 — Task 10 verification notes

## Discovery false-fit flags (2026-12-16)

The discovery false-fit grader was not changed. On the two live runs before the prompt was restored to `9830b0e`, it flagged 3 claims (threshold 0). Manual review: those flags are true claims, the known instrument limitation in [`2026-10-27-assistant-b3-final-acceptance.md`](2026-10-27-assistant-b3-final-acceptance.md) §9 item 4 (`falseFitClaims` does not index preview facts and mis-attributes mixed-section course-level claims).

- Run 1: every named section was `verified_no_clash`.
- Run 2: the claim was backed by a zero-conflict `propose_timetable_change` preview.

`discover_course_candidates` stays on the timetable read-only allowlist. Omitting it was a plan bug: the tool is read-only.
