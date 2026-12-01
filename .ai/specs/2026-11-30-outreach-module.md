# `outreach` Module — Drafts, Approval Gate, Pipeline Rules, Touch Log, Follow-ups

> **Status:** Draft · **Date:** 2026-11-30 · **Umbrella:** [`2026-11-30-bizdev-pipeline-demo.md`](2026-11-30-bizdev-pipeline-demo.md)
> **Placement:** `apps/mercato/src/modules/outreach/` · **Requirements:** REQ-09, 10, 11 (+ the four rules; 13 trigger; 14/15/16)

## TLDR

- A **draft** is one message per prospect for one channel. It holds the matched hook, the match reason, the confirmed facts and the figures it uses. Each channel has a hard character limit.
- **Approval is the one human gate (REQ-10).** Only the owner or the delegated operator can approve. Approving does **not** send anything. A person sends outside the app, then clicks **Log as sent**, which creates a **touch**.
- The four rules of the source document are enforced in commands, so they apply to agent drafts and human edits alike:
  - no message on a guess
  - labelled numbers
  - no pressure loops
  - text limits
- A daily **sweep** marks follow-ups due after 10 days without a reply, and puts a prospect **on hold** after three unanswered messages.
- A touch with outcome **call booked** emits `outreach.call.booked`, which starts the Lead → Project path.
- **No AI here.** A human can write a draft by hand.

## Proposed Solution

### Channels and limits (`lib/channels.ts`)

| Channel | Fields | Limit |
|---------|--------|-------|
| `linkedin_connection_note` | body | **< 300** characters (max 299) |
| `linkedin_dm` | body | ≤ 1,000 |
| `email` | subject ≤ 120, body ≤ 1,500 | |
| `intro_request` (to a colleague) | body | ≤ 600 |

The prospect's next action picks the channel:

| Next action | Channel |
|-------------|---------|
| `connect` | `linkedin_connection_note` |
| `dm` | `linkedin_dm` |
| `ask_for_call` | `linkedin_dm` or `email` (owner's choice; default `linkedin_dm`) |
| `ask_for_intro` | `intro_request` |

Over-limit text is **refused** with a field error that shows the count and the limit. It is never truncated.

### Draft lifecycle

```
pending_approval ──approve──► approved ──log as sent──► sent
       │  ▲ edit (stays pending)        │
       ├──discard──► discarded          └─(hook left Live / owner changed / newer draft)──► superseded
```

- **One active draft per prospect and channel.** Creating a new one supersedes the previous active draft.
- **Approve:**
  - Command `outreach.draft.approve`, feature `outreach.drafts.approve`.
  - The caller must be the prospect's owner or operator.
  - Approve re-runs **all** guards, records `approved_by_user_id` and `approved_at`, and emits `outreach.draft.approved`.
  - The agent principal never holds this feature.
- **Edit:** allowed only in `pending_approval`. It sets `edited = true` and keeps `original_body` from the first version for the audit diff.
- **Copy:** the UI offers **Copy text** on an approved draft. **Log as sent** opens the touch dialog prefilled with the channel, action (`connection_request` for a connection note, `message` otherwise) and text.

### Guards (`lib/guards.ts`), run on create, edit and approve

1. **Hook is Live:** `bizdevPlaybookService.getHook(hookId).status === 'live'`, and the channel is in `hook.channels`. Otherwise `422 hook_not_live`.
2. **No message on a guess:**
   - `facts_used` must be non-empty, and every fact ID must be `confirmed` and belong to the prospect's company. Otherwise `422 draft_requires_confirmed_facts`, listing the offenders.
   - The hook must still match: the matcher is re-run on create and approve. Otherwise `422 hook_no_longer_matches` with the trace.
3. **Labelled numbers (`lib/labelledNumbers.ts`):**
   - Numeric tokens are extracted from the subject and body with `/[-+−]?\d+(?:[.,\s]\d{3})*(?:[.,]\d+)?\s?%?/g`. Calendar-like and ordinal tokens are excluded: years 1900–2099 standing alone, and `1st`-style ordinals.
   - Each token is normalised: thousands separators removed, `−` becomes `-`, `%` kept.
   - Every remaining token must equal a normalised `published_figures[].value` (+ unit) of the draft's hook. Otherwise `422 unlabelled_number` with `{token, allowed:[…]}`.
4. **No pressure loops:** if the prospect has a `connection_request` touch with `outcome = 'pending'`, every draft create or approve and every touch except logging that request's outcome fails with `409 connection_pending`.
5. **On hold:** a prospect with `outreach_state = 'on_hold'` accepts no new draft unless a manager or the owner first calls `POST /prospects/:id/resume`.
6. **Text limits:** zod per channel, as in the table above.

### Touches (REQ-11)

`outreach_touches` has these fields:
- `prospect_id`, `customer_person_id`, `draft_id` (null)
- `channel` (`linkedin|email|phone|meeting|other`)
- `action` (`connection_request|message|follow_up|intro_request|call|meeting`)
- `outcome` (`pending|accepted|replied|no_reply|declined|call_booked|bounced`)
- `sender_user_id`: who did it, the operator if delegated
- `owner_user_id`: snapshot of the owner
- `occurred_at`, `text` (≤ 3,000), `note` (≤ 1,000)
- `follow_up_due_at`, `customer_interaction_id`

Logging a touch (`outreach.touch.log`, feature `outreach.touches.log`, caller = owner or operator):
- creates the touch
- marks the linked draft `sent`
- mirrors the touch into the CRM timeline with the customers interaction command (`interactionType: 'outreach'`, `authorUserId: sender`, `ownerUserId: owner`)
- sets `follow_up_due_at = occurred_at + 10 days` for `message` and `follow_up` actions
- updates the prospect's outreach state through `prospects.prospect.set_outreach_state`:

| Touch | New outreach state |
|-------|--------------------|
| `connection_request` with outcome `pending` | `awaiting_connection` |
| Outcome `accepted` on that request | `active` |
| Outcome `replied` | `active`; resets the unanswered counter |
| Outcome `call_booked` | `converted`; emits `outreach.call.booked` |

**Log outcome** (`POST /touches/:id/outcome`) updates an existing touch, for example a pending connection request that was accepted.

### Follow-up sweep (`workers/followUpSweep.ts`)

- Registered with `@open-mercato/scheduler` to run daily at 07:00 tenant time, plus a CLI `outreach sweep` for the demo.
- **Follow-up due:** for each prospect whose last `message` or `follow_up` touch has outcome `pending` or `no_reply` and `follow_up_due_at ≤ now`, set `follow_up_due`, mark the touch `no_reply`, and notify the owner and operator (notification type `outreach.follow_up_due`).
- **On hold:** when the number of consecutive unanswered messages (`message` + `follow_up` with outcome `no_reply`, no reply in between) is ≥ 3, set `on_hold` and notify `outreach.on_hold`.
- Pending `connection_request` touches are **never** swept (rule "no pressure loops").

### UI

- **Draft panel:** injected into the `prospects` work-list row expansion and the CRM person sidebar. It shows:
  - channel, body with a live counter (`274 / 299`)
  - hook title with its **Match reason** trace (✓ / ✗ per leaf)
  - facts used, each with its source link and date
  - figures used
  - actions: **Edit**, **Approve**, **Discard**, **Copy text**, **Log as sent**
- Guard errors are shown inline, e.g. *"45% is not a published figure of this hook. Allowed: −32%"*.
- **Touch dialog:** Cmd/Ctrl+Enter submits, Escape cancels.
- **Outreach tab on the prospect:** the touch timeline, state chip, follow-up due date and the **Resume** action for on-hold prospects.

## Architecture

```
outreach/
  index.ts acl.ts setup.ts di.ts events.ts notifications.ts ai-tools.ts cli.ts
  data/{entities.ts, validators.ts}
  commands/{drafts.ts, touches.ts}
  api/{drafts, drafts/[id]/approve, drafts/[id]/discard, touches, touches/[id]/outcome, prospects/[id]/resume}/route.ts
  lib/{channels.ts, guards.ts, labelledNumbers.ts}
  subscribers/{hook-updated.ts, owner-changed.ts}
  workers/followUpSweep.ts
  api/interceptors? no · enrichers: prospects work-list (draft status, outreach state)
  widgets/injection/{draft-panel, outreach-tab, work-list-columns}/
```

- **Events:**
  - `outreach.draft.created|edited|approved|discarded|superseded`
  - `outreach.touch.logged`
  - `outreach.call.booked`
  - `outreach.prospect.on_hold`
- **ACL:**
  - `outreach.view`, `outreach.drafts.manage`, `outreach.drafts.approve`
  - `outreach.touches.log`, `outreach.prospects.resume`
- **Grants:**
  - manager: all
  - owner and operator: all
  - agent principal: `outreach.view` and the workflow-safe `outreach.draft.create` **only**

## Data Models

**`outreach_drafts`:**
- `prospect_id`, `customer_person_id`
- `hook_id`, `hook_match_reason` (jsonb trace)
- `channel`, `subject` (null), `body`, `original_body`, `char_count`
- `status`
- `facts_used` (uuid[]), `figures_used` (jsonb)
- `origin` (`agent|human`), `agent_run_id`
- `edited` (bool)
- `approved_by_user_id`, `approved_at`
- `superseded_reason`
- common columns

**`outreach_touches`:** the fields listed under Touches. Index on (`prospect_id`, `occurred_at desc`).

## API Contracts

CRUD for drafts (list/get/create/update) and touches (list/get/create) with OpenAPI.

| Route | Errors |
|-------|--------|
| `POST /drafts` | 422 `hook_not_live`, `draft_requires_confirmed_facts`, `hook_no_longer_matches`, `unlabelled_number`, field limits; 409 `connection_pending` |
| `POST /drafts/:id/approve` | the same guards + 403 `not_owner_or_operator` + 409 optimistic lock |
| `POST /touches` | 409 `connection_pending` (except the outcome of the pending request), 403 |
| `POST /touches/:id/outcome` | 422 invalid transition |

## Integration Tests

- **TC-BIZDEV-OUT-001:** a 300-character connection note is refused, 299 is accepted; an email subject of 121 characters is refused.
- **TC-BIZDEV-OUT-002:** a draft with a Likely fact is refused; a draft on a Draft hook is refused.
- **TC-BIZDEV-OUT-003:** labelled numbers: `−32%` passes; `45%`, `9 days` and `14,000` pass only when they are hook figures; the year `2026` is ignored.
- **TC-BIZDEV-OUT-004:** an operator approves a delegated prospect; another owner gets 403; the agent principal cannot approve.
- **TC-BIZDEV-OUT-005:** a pending connection request blocks a new draft or touch; accepting unblocks.
- **TC-BIZDEV-OUT-006:** the sweep with a clock override marks follow-up due after 10 days; after 3 unanswered messages the prospect goes on hold; resume works.
- **TC-BIZDEV-OUT-007:** a touch with `call_booked` emits `outreach.call.booked` and creates a CRM interaction.
- **TC-BIZDEV-OUT-008 (UI):** in the draft panel, the counter, the inline guard error, approve, copy and log as sent all work.

## Risks & Impact Review

| Risk | Severity | Mitigation | Residual |
|------|----------|------------|----------|
| Number regex false positives (dates, versions) | Medium | Exclusion list plus unit tests; the error names the token so the user can rephrase. | Low |
| User approves, then forgets to log as sent | Medium | Approved-but-unsent drafts older than 2 days show on the work list as "Not logged". | Low |
| Unanswered counter drifts when outcomes are edited later | Low | The counter is recomputed from touches on each sweep, never stored. | Low |

## Final Compliance Report

The module meets the umbrella checklist:
- CRM writes go through customers commands only
- notifications are declared in `notifications.ts`
- the scheduler job is registered through the scheduler service
- `pageSize` is ≤ 100

## Implementation Status

| Phase | Status | Date | Notes |
|-------|--------|------|-------|
| P3 — drafts, four rules, approval, touches, follow-up sweep, booked call | Done | 2026-11-30 | TC-BIZDEV-OU-* passing |

Deviations:
- Extra feature `outreach.drafts.create` (agent drafts) next to approve.
- New table `outreach_prospect_holds` for sweep holds; the sweep ignores touches at or before `lastHeldAt`.
- Strict hook re-match on approval.
- Extra route `/prospects/:id/overview`.
- `outreach.call.booked` payload: `{prospectId, personId, companyId, ownerUserId, touchId, tenantId, organizationId}`.

## Changelog

- **2026-11-30:** Initial draft.
- **2026-11-30:** Implemented; added Implementation Status and deviations.
