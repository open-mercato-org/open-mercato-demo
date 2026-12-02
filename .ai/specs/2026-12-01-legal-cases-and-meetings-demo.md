# Legal Cases and Legal Meetings (legal_review demo)

**Status:** Implemented (demo); QA pending
**Module:** `apps/mercato/src/modules/legal_review` (app module, enterprise-agents gated)
**Related:** [Documents AI review findings](./2026-11-11-documents-ai-review-findings.md), [Calendar event type React panels](./2026-09-28-calendar-event-type-react-panels.md), [Calendar event type extensions](./2026-09-28-calendar-event-type-extensions.md)

## TLDR

A law-firm demo on top of the NDA review example. CRM companies are the firm's clients and their
meetings live in the CRM calendar. A **Legal case** (`legal_review_cases`) belongs to one client
company, has a description and many documents; each document is a `LegalMatter` with its own AI
review. A custom calendar event type **Legal meeting** shows the linked case, the client and
"Open case" / "Open review" buttons in the event editor. From a case the presenter opens a
document's review or runs the AI review on it, reusing the existing matter → NDA review workflow.

## Data model

`legal_review_cases` (`LegalCase`, entity id `legal_review:legal_case`):

| Column | Type | Notes |
|---|---|---|
| `id`, `organization_id`, `tenant_id` | uuid | standard scope |
| `reference` | text | e.g. `LC-2026-0142` |
| `title` | text | |
| `description` | text null | |
| `client_company_id` | uuid | FK id into `customer_entities` (kind `company`), no ORM relation |
| `client_name` | text | display-name snapshot taken on write |
| `responsible_user_id` | uuid null | auth user id |
| `practice_area` | text | `commercial` \| `corporate` \| `employment` \| `ip` \| `litigation` \| `other` |
| `status` | text | `intake` \| `in_progress` \| `in_review` \| `closed` |
| `source_interaction_id` | uuid null | FK id into `customer_interactions` (the meeting) |
| `due_at` | timestamptz null | case due date |
| `created_at`, `updated_at`, `deleted_at` | timestamptz | optimistic locking on `updated_at` |

`legal_review_matters` gains nullable `case_id` (+ index). A case has many matters (one per document).

### Meeting ↔ case link

The case stores `source_interaction_id`. The Legal meeting panel resolves its case through
`GET /api/legal_review/cases?sourceInteractionId=<meetingId>`.

**Deviation from the brief:** the meeting does not carry the case in `linkedEntities`. The customers
validator restricts `linkedEntities[].type` to `company | deal | offer | resource | person`
(`packages/core/src/modules/customers/data/validators.ts`), so a `legal_case` link is rejected with
400 and the calendar editor would fail to save any meeting that kept one. Supporting it needs an
additive change in `packages/core` (accept namespaced `module:entity` types), which is out of scope
for this app-module demo.

## Commands and events

| Command | Undo | Notes |
|---|---|---|
| `legal_review.cases.create` / `.update` / `.delete` | yes | snapshot before/after, emits `legal_review.case.created/updated/deleted` (persistent) |
| `legal_review.cases.attach_document` | yes (soft-deletes the matter) | creates a matter with `caseId`, emits `legal_review.matter.created` |
| `legal_review.matter.start_review` | no | starts the NDA review run for a matter (`startNdaReviewForMatter`) |

The `legal_review.matter.created` subscriber skips matters that belong to a case: case documents are
reviewed on demand ("Run AI review"), so a freshly seeded or attached document stays unreviewed.
Matters created from the document page keep starting the review immediately. Both paths call the
same `startNdaReviewForMatter` + in-process runner (`lib/reviewRunner.ts`).

The document page matter header also offers **Run AI review** for a matter still in `requested`
(same endpoint), so the review can be started from "Open review" as well.

ACL: `legal_review.cases.view`, `legal_review.cases.manage` (admin: both, employee: view).

## API

| Method & path | Feature | Purpose |
|---|---|---|
| `GET/POST/PUT/DELETE /api/legal_review/cases` | cases.view / cases.manage | `makeCrudRoute` + commands; filters `id`, `ids`, `clientCompanyId`, `sourceInteractionId`, `status`, `search` |
| `GET /api/legal_review/cases/{id}/documents` | cases.view | case matters with document title, stage and latest-review finding counts |
| `POST /api/legal_review/cases/{id}/documents` | cases.manage + matters.manage | attach a document (`attach_document`) |
| `POST /api/legal_review/matters/start-review` | matters.manage | `{ matterId }` → `start_review`; 202 `{ started, reason? }` |
| `GET /api/legal_review/matters?caseId=` | matters.view | new filter |

Responses carry `updatedAt` for optimistic locking.

## UI

- **Legal cases** list (`/backend/legal_review/cases`, sidebar group Documents) with create.
- **Case detail** (`/backend/legal_review/cases/{id}`): client link to `/backend/customers/companies-v2/{id}`,
  description, lawyer, status, practice area, source meeting (date, title, link to the calendar),
  Documents table (title, stage, open blocking / warning / info counts) with **Open review**
  (document page) and **Run AI review** (starts the run, then navigates to the document page where
  the matter header shows the agent progress). "Attach document" dialog and edit page.
- **CRM company** tab "Legal cases" (`detail:customers.company:tabs`).
- **Calendar** event type `legal_meeting` (widget on `calendar:customers.event-types`) and a wrapper on
  `section:customers.calendar-event-editor.type-panel` that adds the Legal case panel for that type.

## Demo script

Seed (fictional, `.example` domains): firm users Eleanor Whitfield (Partner), Marcus Bennett (Senior
Associate), Priya Raman (Paralegal) with staff profiles; clients Harbor Lane Analytics, Brightwater
Logistics, Quillfeather Software, Northgale Freight Cooperative, Pinecrest Health Partners with
addresses, tags and contacts; eleven weekday meetings over ±2 weeks; cases LC-2026-0142 (demo),
LC-2026-0137, LC-2026-0129, LC-2026-0118 with full-text NDAs, all unreviewed.

1. Calendar → previous week → Legal meeting "NDA kick-off with Harbor Lane Analytics" → Edit.
2. The Legal case panel shows `LC-2026-0142`, the client and the documents → **Open case**.
3. Case page → Documents → `LG-2001 · Mutual NDA · Harbor Lane Analytics` → **Run AI review**.
4. The document page opens; the matter header shows "Review agent is analysing the document…";
   findings appear in the Changes panel; deciding the blocking ones releases the matter.

## Integration coverage

- `TC-LEGAL-002` case CRUD API, filters by client and meeting, optimistic locking, delete.
- `TC-LEGAL-003` attach document to a case, list case documents, matter `caseId` filter, no auto review.
- `TC-LEGAL-004` UI: company tab lists the client's cases; case page shows documents and actions.
- `TC-LEGAL-005` UI: calendar Legal meeting panel shows the linked case with Open case / Open review.

No test starts a real agent run (the review start endpoint is only exercised for validation/404).

## Risks

| Risk | Mitigation |
|---|---|
| Event type unknown where widgets are not loaded (CLI seed) | type also registered in `di.ts` via `calendarEventTypeRegistry` |
| Running the AI review costs a real OpenAI call | only on explicit "Run AI review"; nothing auto-starts for case documents |
| Client name snapshot drifts after a CRM rename | refreshed on each case update; links use the id |

## Implementation Status

| Phase | Status |
|---|---|
| Entity, migrations, commands, API | Done |
| Pages, CRM tab, calendar type + panel, document header Run AI review | Done |
| Seed + CLI (realistic firm/client data), unit + integration tests | Done |

## Changelog

- 2026-12-01: Initial spec.
- 2026-12-01: Implemented. Added `due_at`; on-demand review runs under the clicking user; realistic demo seed
  (firm users, five clients, eleven meetings, four cases); integration specs clean up from `afterAll`;
  TC-LEGAL-001 attaches its matters to a fixture case so no review run starts.
- 2026-12-01: The seed gives the lawyers' staff profiles a planner rule set "Whitfield Marsh office hours" (Mon–Fri 08:30–18:30, seed timezone), also on an already-seeded organization, so the meeting editor no longer warns "No availability schedule covers this time".
