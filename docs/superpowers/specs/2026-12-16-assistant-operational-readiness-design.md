# What2Reg AI — Operational Readiness, Usage Verification, and Investigations

**Date:** 2026-12-16
**Status:** Design approved in brainstorming; awaiting written-spec review. Not yet planned or implemented.
**Baseline:** `dev` @ `c1c936e` (production `main` @ `cbf0847`)
**Inputs:** [V2.3.5-D admin controls spec](2026-10-28-assistant-v2-3-5-d-admin-controls-design.md), [V3 design](2026-12-12-what2reg-v3-design.md), [V3 independent review](../audits/2026-12-12-what2reg-v3-independent-architectural-review.md), [preview worker guide](../../preview-worker.md), and read-only probes of the production database on 2026-12-16.

## 1. Summary

Three concerns were raised before releasing the assistant to students. The investigation found:

1. **Usage metrics on staging.** Of the two banners, one is intentional and the other comes from the production schema. Preview never records usage by design. "Temporarily unavailable" means the production database lacks migrations `20261028`, `20261029`, and `20261101`. The same gap blocks the release: once `dev` merges to `main` without them, every assistant turn returns 503.
2. **Student error handling.** The server classifies failures, but the browser regex-matches one string. Retry timing is lost, step-limit exhaustion is silent, and raw provider error text reaches the browser.
3. **Conversation inspection.** No investigation path exists. Content-free metadata covers the likely abuse scenarios, but admins cannot act on an account. Student-initiated reports cover the cases where content matters.

The work is split into three workstreams that are planned and shipped separately:

| Workstream | Ships | Blocks student release |
|---|---|---|
| A. Schema readiness and usage verification | Before merging `dev` to `main` | Yes |
| B. Student error contract | Before switching access to `everyone` | Yes |
| C. Investigations: reports, account metadata, suspension, privacy policy | Privacy policy before release; tooling at or shortly after release | Privacy policy yes; tooling no |

## 2. Findings

### 2.1 Confirmed defects

1. **Production schema is missing three migrations (release blocker).** Evidence from the production database, using the preview worker's credentials:
   - `assistant_turn_charges` and `assistant_usage_events` return 404.
   - `rpc/assistant_usage_daily` returns `PGRST202` (function not found).
   - `app_config.ai_quota_per_hour` returns `42703` (column does not exist).

   `main` ends at migration `20261024`, so production is consistent today. On `dev`, `claimAgentTurn` throws when `claim_assistant_turn` is missing (`lib/assistant/rate-limit.ts:124-137`), and the route answers 503 (`app/api/copilotkit/[[...slug]]/route.ts:209-215`). The V3 release sequence (§9.2) has no migration step.
2. **The migration ledger has drifted.** `public.schema_migrations` records the 22 files through `20261018_assistant_access.sql`. `20261024_course_equivalences.sql` is live (its tables and RPCs exist) but unrecorded. `scripts/apply-sql.mjs` neither records nor checks the ledger, and nothing verifies the schema before a deploy.
3. **Step-limit exhaustion is silent.** `BuiltInAgent` stops with `stepCountIs(maxSteps)` and emits a normal `RUN_FINISHED`. Students see tool cards and no answer. The `execution_limit` copy in `lib/assistant/error-message.ts` is unreachable: no server path sends that code to the client.
4. **Raw provider error text reaches the browser.** `BuiltInAgent` puts `err.message` into the `RUN_ERROR` event (`@copilotkit/runtime/dist/agent/index.mjs` around lines 1060 and 1116). The UI shows friendly copy, but the raw text is visible in the network response.
5. **Quota denials give no timing.** The AG-UI client exposes only `status` and `payload` on HTTP errors, so the `Retry-After` header is lost. The 429 body has no wait time or window. Students see "try again later" whether the wait is 3 minutes or 20 hours.
6. **Admin usage panel labels.**
   - "In flight" shows every `accepted` row in the window, which are runs that never finalized. It does not mean in flight.
   - "Temporarily unavailable" also covers a permanently missing schema.
   - The preview banner says to use production admin, which has no usage panel until release.
7. **Access denial has a single code.** `canUseAssistant` returns a boolean, so the kill switch, testers-only mode, and a missing account all produce "Assistant access required."

### 2.2 Intentional behaviour (unchanged)

- Preview workers record no usage and keep quota in memory (V2.3.5-D §8, `docs/preview-worker.md`).
- Charged at acceptance, never refunded (V2.3.5-D §1).
- No prompt, reply, or tool argument is stored by default (V2.3.5-D §1). Workstream C keeps this default.

### 2.3 Missing capabilities

- No way to investigate a reported problem or suspected abuse. Usage events are pseudonymous. Production Worker logs are sampled at 10% (`wrangler.jsonc` `head_sampling_rate: 0.1`) and contain no content.
- No per-account action. Access is global (`off` / `testers` / `everyone`).
- No alert when the provider balance runs out or the provider key fails. V3 relies on the prepaid DeepSeek balance as the spending cap, so its exhaustion is expected and must be noticed.
- No isolated end-to-end verification of usage accounting. V2.3.5-D §9 promised an opt-in local database test; it was not built.
- The privacy policy (`app/privacy-policy/page.tsx`, `app/privacy-policy/zh/page.tsx`) does not mention the on-site assistant or DeepSeek.
- No warning before the per-chat turn limit, and no recovery action in the chat alert.

### 2.4 Unresolved uncertainties

- Whether a user message rejected before execution (409/429/403) stays in the transcript. `addMessage` runs before `runAgent` (`components/assistant/assistant-chat.tsx:100-102`), so it probably does. Verify in a browser before Workstream B's draft-restore step.
- Whether the runtime serializes the observable's error a second time after `RUN_ERROR`. Workstream B's test must check the whole SSE body, not just the event.
- Whether Clerk restricts sign-up by email domain. App code does not; the dashboard setting was not checked. This affects how likely multi-account abuse is, not the design.
- Whether Macau's Personal Data Protection Act imposes notice or cross-border requirements for sending student messages to DeepSeek. This needs the team's judgement; the policy text in §5.5 is a disclosure, not legal advice.

## 3. Workstream A — Schema readiness and usage verification

### 3.1 Apply the missing migrations before the release

Apply `20261028_assistant_admin_ops.sql`, `20261029_assistant_limit_min_only.sql`, and `20261101_assistant_turn_replay_cap.sql` to production, in that order, **before** merging `dev` to `main`.

This is safe for the code running on `main`:

- The new `app_config` columns are nullable. Every `main` reader selects explicit columns (`lib/config/app-config-core.ts`, `app/api/admin/app-config/route.ts`, `lib/assistant/access.ts`).
- The new tables and RPCs are service-role only and unused by `main`.
- `prune_assistant_telemetry` deletes old `request_rate_limits` rows only when called, and `main` never calls it.

Applying them is a deployment action and needs explicit approval at execution time. The runbook goes in the plan: apply each file with `scripts/apply-sql.mjs`, then run the §3.2 check.

### 3.2 Schema readiness check

A read-only script, `scripts/check-schema.mjs`:

- Reads the target's PostgREST OpenAPI document with the service key. It needs no direct database connection.
- Verifies a manifest of objects the current branch requires: tables, RPCs, and `app_config` columns. The manifest lives in `supabase/required-objects.json` and starts with the assistant objects plus everything `main` already uses.
- Compares `supabase/migrations/*.sql` with `schema_migrations` and lists unrecorded files as warnings. The ledger is advisory because of the drift in §2.1.
- Exits non-zero when a required object is missing.

It runs as a manual release-checklist step against production. CI has no production credentials, so it is not a CI job.

`scripts/apply-sql.mjs` gains ledger recording: after a successful apply it inserts `(filename, checksum)` into `schema_migrations`, and it refuses to re-apply a recorded file without `--force`. The `20261024` row is backfilled once.

### 3.3 Dashboard corrections

- `readAssistantUsageSummary` reports `error: "usage_schema_missing"` when Supabase returns `PGRST202`, `PGRST205`, `42P01`, or `42703`, and `usage_unavailable` otherwise. The panel says "Usage tables are not installed on this database" for the former.
- Rename "In flight" to "Unfinished runs" with a tooltip: "Accepted runs that never recorded a result."
- Preview banner: "Preview worker: showing production usage, read-only. Turns on this preview are not recorded."

### 3.4 Provider failure alert

On the first `provider_balance` or `provider_auth` failure in an isolate per hour, `finalizeRunUsage` sends a Telegram message through the existing `sendTelegramMessage`. The message contains the error class, the time, and a link to `/admin/assistant`, with no user or content. It is skipped on preview.

The usage panel adds a 24-hour "Provider failures by type" breakdown (`error_class` counts).

### 3.5 Verification without breaking environment isolation

Preview cannot verify recording without writing to production, so it is not used for that. Verification has three layers:

1. **Opt-in database integration test.** `tests/integration/assistant-usage.db.test.ts` is skipped unless `ASSISTANT_DB_TEST_URL` points at a local Supabase stack (`supabase start`). It applies all migrations to a fresh database, then asserts:
   - a first turn charges once;
   - a tool continuation and a same-turn retry do not charge;
   - the ninth identical replay charges again;
   - an hour-window denial writes `denied_quota` and increments no counter;
   - `finalizeRunUsage` updates the `accepted` row to `completed` with tokens;
   - `assistant_usage_daily` and the summary match these events.
2. **Local end-to-end.** `npm run dev` against the local stack with a real provider key and `DISABLE_RATE_LIMIT` unset. Send three turns, one of which triggers a frontend tool. The admin panel shows 3 charged turns and non-null tokens.
3. **Production smoke**, added to V3 §9.2 step 4 with access set to `testers`. The same three-turn script, plus one quota denial forced by temporarily setting `ai_quota_per_hour = 1` and then clearing it. Expected numbers are written down beforehand.

Rejected: a separate staging Supabase project, which breaks preview's read-production design and adds data sync; and letting preview write environment-tagged rows to production, which pollutes metrics and breaks isolation.

## 4. Workstream B — Student error contract

### 4.1 Server contract

All errors keep `{ error: { code, message, details? } }` from `apiError`.

| Status | Code | `details` | When |
|---|---|---|---|
| 401 | `unauthorized` | — | Signed out or session expired |
| 403 | `assistant_off` | — | Access mode `off` |
| 403 | `assistant_not_enabled` | — | `testers` mode and not a tester |
| 403 | `assistant_suspended` | — | Account suspended (Workstream C) |
| 409 | `conversation_limit` | `{ maxTurns }` | Turn limit reached |
| 413 | `payload_too_large` | — | Unchanged |
| 429 | `quota_exhausted` | `{ window: "hour" \| "day", retryAfterSeconds }` | Quota denied |
| 503 | `temporarily_unavailable` / `assistant_unavailable` | — | Quota store down / no provider key |

`canUseAssistant` becomes a thin wrapper over a new `resolveAssistantAccess(userId)`, which returns `{ allowed: true }` or `{ allowed: false, reason: "signed_out" | "off" | "not_enabled" | "suspended" }`. The route maps reasons to codes. `GET /api/assistant/access` adds `reason` and, when allowed, `maxTurns`. Workstream B defines the `suspended` reason, code, and copy; it is only produced once Workstream C adds the suspension check (§5.4).

### 4.2 In-stream errors

The agent middleware in `lib/assistant/agent.ts` pipes `next.run(...)`:

- A `RUN_ERROR` event's `message` is replaced by the run's classified code: `telemetry.errorClass`, falling back to `provider_error`. An observable error is rethrown as `new Error(code)`. No provider text leaves the server.
- If the run finishes with `telemetry.lastFinish === "tool-calls"` and `telemetry.steps >= telemetry.maxSteps`, the middleware emits `RUN_ERROR` with message `execution_limit` instead of `RUN_FINISHED`. Telemetry keeps the `execution_limit` outcome and does not set `errorClass`.

### 4.3 Client

`lib/assistant/error-message.ts` adds `parseAssistantError(error: unknown): AssistantNotice`:

```ts
type AssistantNotice = {
  kind: "limit" | "failure";
  code: string;
  message: string;
  action?:
    | { type: "new_chat" }
    | { type: "retry" }
    | { type: "sign_in" }
    | { type: "support" }
    | { type: "wait"; until: string };
};
```

It reads `status` and `payload.error` from the AG-UI error when present, and otherwise matches the message string. In-stream codes arrive as strings. `describeAssistantError` remains as the string fallback.

Behaviour:

- **Styling.** `kind: "limit"` renders as a neutral notice. `kind: "failure"` keeps the destructive style.
- **Action button.** The alert renders a button for the action: New chat, Retry, Sign in, or Contact support. For `wait`, it shows the local time instead of a button.
- **Draft restore.** On a pre-execution rejection (401, 403, 409, 413, 429), the just-added user message is removed and its text restored to the composer. Mid-stream failures keep the message and offer Retry, which re-runs without re-adding it.
- **Turn-limit warning.** When three or fewer turns remain, the composer shows "N messages left in this chat." `maxTurns` comes from the access endpoint.

### 4.4 Student copy

| Code | Kind | Message | Action |
|---|---|---|---|
| `quota_exhausted` (hour) | limit | "You've reached this hour's assistant limit. You can ask again at {time}." | wait |
| `quota_exhausted` (day) | limit | "You've reached today's assistant limit. You can ask again at {day, time}." | wait |
| `conversation_limit` | limit | "This chat has reached its {maxTurns}-message limit. Start a new chat to keep going." | new_chat |
| `execution_limit` | limit | "That question needed more steps than one answer allows. Try fewer courses at once, or split it into parts." | none |
| `payload_too_large` | limit | Unchanged | new_chat |
| `assistant_off` | limit | "The assistant is turned off right now. Search, reviews, and the timetable still work." | none |
| `assistant_not_enabled` | limit | "The assistant isn't available on your account yet." | none |
| `assistant_suspended` | limit | "Your access to the assistant is paused. Contact support if you think this is a mistake." | support |
| `unauthorized` | limit | "Your session has expired. Sign in again to keep chatting." | sign_in |
| `provider_timeout` | failure | "The assistant took too long to answer. Please try again." | retry |
| `provider_rate_limit` | failure | "The assistant is busy right now. Please try again shortly." | retry |
| `provider_balance`, `provider_auth`, `provider_error`, `temporarily_unavailable`, `assistant_unavailable` | failure | "The assistant is temporarily unavailable. Please try again in a few minutes." | retry |

`provider_auth` no longer tells students to contact support. The team learns about it from the §3.4 alert.

## 5. Workstream C — Investigations

### 5.1 Threat model

| Scenario | Likelihood | Metadata detects it? | Content needed? |
|---|---|---|---|
| Using it as a free general chatbot | Likely | Yes: high output tokens, few course-tool calls | No |
| Multiple accounts to multiply quota | Plausible | Yes: active accounts, total tokens | No |
| Scripted access, including free replays (one charge funds up to 8 provider runs) | Plausible | Yes: uncharged-run share, tokens per charge | No |
| Jailbreak, then a circulated screenshot | Possible; highest reputational impact | Partly: locates the run, not the words | Yes, to verify; usually from the reporter or by reproduction |
| Malicious review text steering the assistant | Possible | Partly: tool names; the review is already stored | Rarely |
| Harassing others | Not applicable: replies are only shown to the asker | — | — |

Conclusion: the likely abuse is about behaviour, and so is the remedy (suspend the account, lower quotas, fix the prompt). Content matters only for "what exactly did it say", which reports cover.

### 5.2 Report a conversation

**Student flow.**
- A "Report a problem" action in the chat header menu.
- The dialog has:
  - a reason: Wrong information, Harmful or inappropriate, Something broke, or Other;
  - an optional note of up to 1,000 characters;
  - the consent line "This sends the messages in this chat to the What2Reg team. They're kept for 90 days."

**Snapshot.**
- The browser sends the last 30 messages of `agent.messages`: user and assistant text, tool names, and tool results.
- Each text is capped at 4,000 characters and each tool result at 1,000.
- The total is capped at 64 KB, and the server re-validates every cap.
- Agent context, which holds the timetable digest and pasted import pairs, is never included.

**Endpoint.**
- `POST /api/assistant/report` requires sign-in but not assistant access, so a suspended student can still report.
- Rate limit: 5 per hour through `consumeRateLimit` with a new `assistant_report` action.
- On preview the write is refused, and the dialog says reports are disabled on preview.

**Server-side corroboration.** The server stores `thread_hash` (from `threadId`) and `user_hash`. The admin view joins `assistant_usage_events` for that thread hash, showing times, outcomes, tokens, tool names, and error classes. These are server facts, unlike the client-supplied snapshot.

**Storage.** A new `assistant_reports` table:

```sql
create table public.assistant_reports (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  reporter_id text not null,          -- Clerk user id, for follow-up
  user_hash text not null,
  thread_hash text not null,
  reason text not null check (reason in ('wrong_info','harmful','broken','other')),
  note text,
  transcript jsonb not null,
  page_path text,
  status text not null default 'open' check (status in ('open','resolved','dismissed')),
  admin_note text,
  resolved_by text,
  resolved_at timestamptz
);
```

RLS is enabled, with no client grants and service-role access only. The existing `reports` table is not reused because its `target_id bigint not null` and course and instructor columns are comment-specific.

**Notification.** A Telegram message with the report id, reason, and an admin link. No transcript or note text goes to Telegram, which is a third party.

**Retention.** A new `prune_assistant_reports()` RPC deletes reports 90 days after `created_at`. It is called from `maybePruneAssistantTelemetry`. It is a separate function so that `prune_assistant_telemetry`'s return type stays unchanged.

**Admin.**
- `/admin/assistant/reports` lists reason, time, and status.
- `/admin/assistant/reports/[id]` shows the transcript and the linked usage events, and lets the admin set the status and a note.
- Any admin may open a report. Every transcript view writes `assistant_report.view`, and status changes write `assistant_report.update`.

### 5.3 Account metadata

**Data.**
- `RunTelemetry` gains `toolNames: string[]`: deduplicated, at most 16, from `withStepMetrics`. `assistant_usage_events` gains `tool_names text[]`.
- Tool names are fixed identifiers. Arguments are never stored.

**Accounts view.**
- A new RPC, `assistant_usage_accounts(target_hours integer, row_limit integer)`, returns per `user_hash`:
  - runs, charged turns, and uncharged runs;
  - denials, runs with no tool call, and provider errors;
  - input and output tokens;
  - first and last seen.
- The time window is 24 hours or 7 days; the row limit defaults to 20 and is capped at 50.
- It is service-role only and allowed on preview through the read-only allowlist.

**Daily chart.** `assistant_usage_daily` adds `active_accounts`. Changing the return type requires `drop function` before `create`.

**Admin UI.**
- An Accounts section in the usage panel shows the top accounts by tokens, with the first 8 hash characters.
- Lookup by email or Clerk id: the server resolves the Clerk id, hashes it, and shows that account's last 200 events.
- Lookup from a list row uses the hash directly.
- Every lookup writes `assistant_usage.lookup` with the target hash and an optional reason. The email is never written to the audit log.

### 5.4 Account suspension

```sql
create table public.assistant_suspensions (
  user_hash text primary key,
  reason text not null,
  created_by text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz
);
```

- `resolveAssistantAccess` checks suspension **first**, before the `everyone` shortcut.
- The lookup is cached for 60 seconds per hash, under a tag that suspend and lift both revalidate.
- An expired row counts as not suspended.
- If the read fails, the check **fails open** and logs. A transient error must not disable the assistant for everyone, and quotas still apply.
- Any admin may suspend or lift, from a list row or a lookup, without learning the identity. A reason is required; expiry is optional.
- Suspend and lift write `assistant_suspension.add` and `assistant_suspension.remove` to the audit log.

### 5.5 Privacy policy

Add a section 16, "On-site AI Assistant", to `app/privacy-policy/page.tsx` and `app/privacy-policy/zh/page.tsx`. It states:

- Messages and the timetable summary are sent to DeepSeek to generate replies, under DeepSeek's policies. Pasted SI WEB text never leaves the browser; only course-code and section pairs are used.
- What2Reg does not store conversations by default.
- Usage metadata is kept for 90 days. It contains an irreversible account hash, time, outcome, token counts, and tool names, and never message text.
- A reported conversation is stored with the report for 90 days, and only the What2Reg team can read it.
- Accounts under investigation for abuse may have their assistant conversations retained for up to 14 days (§5.6). Access is limited and recorded.

### 5.6 Targeted retention (policy only; not built)

Retention is justified only when **all** of the following hold:

1. A specific incident depends on the exact wording, for example a harmful-output claim, a university or legal request, or a safety concern.
2. The content cannot be obtained from a report or by reproduction.
3. Behaviour-based remedies (suspension, quota, prompt changes) would not resolve it.

If those conditions are met, the permitted form is narrow:

- It covers named account hashes only, and only from that point forward.
- Replies are captured on the server, so the record is authoritative.
- It lasts at most 14 days and expires automatically.
- A platform admin starts it with a recorded reason, and it is audited.

Building it requires its own spec. Retaining all conversations, content scanning, and raising Worker log sampling are out of scope.

## 6. Release sequencing

Changes to V3 §9.2:

1. *(new, before step 2)* Apply the three migrations to production. Record them and backfill `20261024`. Run `scripts/check-schema.mjs` against production; it must pass.
2. Merge `dev` to `main` with access `off` (unchanged). Workstream A is merged by then.
3. *(new)* Before switching access to `everyone`, Workstream B is deployed and the privacy policy section is published.
4. Production smoke (§3.5, layer 3), added to the existing step 4.
5. Workstream C tooling ships when ready. Its migration is applied and checked with the same script before its code deploys.

## 7. Testing

**Workstream A**
- `readAssistantUsageSummary`: maps each missing-schema code to `usage_schema_missing` and any other error to `usage_unavailable`.
- `check-schema.mjs`: pure manifest comparison tested against a fixture OpenAPI document; reports unrecorded ledger files as warnings.
- `apply-sql.mjs`: records the ledger and refuses re-application without `--force` (pure functions extracted and unit-tested).
- Provider alert: sent once per isolate-hour for `provider_balance` and `provider_auth`; never on preview; payload has no hash or content.
- Opt-in integration test (§3.5, layer 1).
- Existing `tests/assistant/usage.test.ts`, `tests/database/assistant-ops-sql.test.ts`, and `tests/supabase/*` pass.

**Workstream B**
- Route: 429 includes `window` and `retryAfterSeconds`; 409 includes `maxTurns`; 403 codes per access reason.
- Middleware: a mock model throwing an error whose message contains `sk-test-secret` produces an SSE body that does not contain that string, and whose `RUN_ERROR` message is the classified code.
- Middleware: a scripted model ending in `tool-calls` at `maxSteps` yields `RUN_ERROR` `execution_limit`; telemetry outcome is `execution_limit`.
- `parseAssistantError`: every row of §4.4, including string-only fallbacks.
- Components:
  - limit and failure styling;
  - each action button calls the right handler;
  - draft restore on a pre-execution rejection;
  - the turn-limit warning appears only at three or fewer turns remaining.
- Existing `tests/api/copilotkit*.test.ts`, `tests/assistant/error-message.test.ts`, and component suites pass.

**Workstream C**
- SQL static tests in the `tests/database/assistant-ops-sql.test.ts` pattern:
  - RLS enabled and no client grants on `assistant_reports` and `assistant_suspensions`;
  - service-role-only RPCs;
  - the prune cutoff is 90 days;
  - `assistant_usage_accounts` caps its row limit.
- Report endpoint:
  - auth required, assistant access not required;
  - rate limit;
  - every size cap enforced server-side;
  - agent context fields rejected;
  - preview write refused;
  - the Telegram payload has no transcript or note.
- Admin routes:
  - admin-only;
  - audit entries written for view, update, lookup, suspend, and lift;
  - lookup audit has the hash and no email.
- Access:
  - suspension overrides `everyone`;
  - an expired suspension is ignored;
  - a read failure fails open;
  - the cache is revalidated on change.
- Privacy policy: the section renders in both languages.

**Every workstream:** full `npm run test`, `npx tsc --noEmit`, `npm run lint`, and `npm run build`. `tests/assistant/read-only-planner.test.ts` passes unchanged.

## 8. Out of scope

Blanket conversation logging, content moderation or keyword scanning, automated abuse detection or alerts beyond §3.4, per-account quota overrides, refunds for failed runs, a separate staging database, raising Worker log sampling, and audit-log retention changes (still deferred per V2.3.5-D).
