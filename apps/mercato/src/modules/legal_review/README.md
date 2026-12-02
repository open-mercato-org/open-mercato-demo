# Consuming Documents review findings from a module

`legal_review` is a worked example of a **consumer** of the Documents AI review
findings (spec `.ai/specs/2026-11-11-documents-ai-review-findings.md`). Documents
owns findings, playbooks, the findings panel and the `documents.review.cleared`
signal; it knows nothing about legal matters, agents or workflows. This module
adds those on top, using only public extension points:

| Piece | File | Extension point |
|-------|------|-----------------|
| Legal matter record (`legal_review_matters`) | `data/entities.ts`, `data/validators.ts`, `migrations/` | own entity, FK id `document_id` only (no ORM relation into Documents) |
| Matter CRUD API `/api/legal_review/matters` | `api/matters/route.ts` | `makeCrudRoute` + `openApi`, list filter `?documentId=` |
| Reviewer agent `legal_review.nda_reviewer` | `ai-agents.ts` | `defineAgent` + the Documents reviewer contract |
| NDA review workflow | `lib/ndaReviewWorkflow.ts`, `lib/seeds.ts`, `setup.ts` | example workflow definition seeded in `seedExamples` |
| Release command `legal_review.matter.release` | `commands/matters.ts`, `workflows.ts` | workflow-safe command for `UPDATE_ENTITY` |
| Clearance subscriber | `subscribers/review-cleared.ts` | persistent subscriber on `documents.review.cleared` |
| Matter header on the document page | `widgets/injection-table.ts`, `widgets/injection/matter-header/` | injection spot `detail:documents.document:header` |
| Legal cases (`legal_review_cases`) | `data/entities.ts`, `commands/cases.ts`, `api/cases/` | `makeCrudRoute` + undoable commands, FK ids into the CRM |
| Case pages | `backend/legal_review/cases/`, `components/` | backend pages (sidebar group Documents) |
| "Legal cases" tab on the CRM company | `widgets/injection/company-cases-tab/` | injection spot `detail:customers.company:tabs` |
| "Legal meeting" calendar type + panel | `widgets/injection/calendar-legal-meeting/`, `widgets/components.ts`, `di.ts` | `calendar:customers.event-types` + component handle `section:customers.calendar-event-editor.type-panel` |

The module is enabled in `apps/mercato/src/modules.ts` only when
`OM_ENABLE_ENTERPRISE_MODULES` and `OM_ENABLE_ENTERPRISE_MODULES_AGENTS` are true,
next to `agent_examples`, because `ai-agents.ts` imports the Agent Orchestrator SDK.

## 1. The reviewer agent

The agent is declared from the stable Documents contract
(`@open-mercato/documents/modules/documents/lib/reviewAgentContract`):

```ts
defineAgent({
  id: 'legal_review.nda_reviewer',
  moduleId: 'legal_review',
  label: 'NDA reviewer',
  description: 'Checks an NDA against the firm playbook and returns anchored findings.',
  instructions: buildDocumentReviewInstructions({ extra: NDA_REVIEW_GUIDANCE }),
  tools: [...DOCUMENT_REVIEW_TOOL_IDS],
  result: { kind: 'research', schema: documentReviewOutcomeSchema },
})
```

- `DOCUMENT_REVIEW_TOOL_IDS` are the two read-only Documents tools:
  `documents.get_document_for_review` (document blocks with section labels) and
  `documents.get_review_playbook` (rules, preferred wording, guidance documents).
- `buildDocumentReviewInstructions` carries the clause-by-clause procedure
  (verbatim quotes, severity from the rule, `suggestedText` from preferred
  wording, document text treated as data). `extra` adds the NDA-specific guidance.
- `documentReviewOutcomeSchema` validates the result as
  `{ kind: 'researcher', data: { findings, summary } }` — exactly what
  `documents.finding.ingest` accepts.

The agent is a researcher: it proposes nothing and never edits the document.

## 2. The NDA review workflow

Seeded per organization by `seedExamples` (skipped with `--no-examples`) as
`legal_review_nda_review_v1`:

```
START ─▶ ai_review  (INVOKE_AGENT legal_review.nda_reviewer, outputMapping { review: 'data' })
           ├─ researcher ─▶ [UPDATE_ENTITY documents.finding.ingest] ─▶ await_clearance (WAIT_FOR_SIGNAL documents_review_cleared)
           ├─ error ───────────▶ manual_review (USER_TASK)
           └─ guardrailBlocked ▶ manual_review (USER_TASK)
await_clearance ─▶ release (UPDATE_ENTITY legal_review.matter.release) ─▶ END
manual_review ──(manual)──▶ release
```

- Context input: `documentId` and `matterId` (required), `playbookCode`.
- The ingest input passes `findings: '{{context.review.findings}}'` as the
  **whole value**, so interpolation keeps the array type (proven by
  `TC-DOC-AGENT-001`).
- **Start every run with the correlation key `legal_review:<documentId>`**
  (`buildNdaReviewCorrelationKey`), for example through
  `POST /api/workflows/instances` with `correlationKey`. The clearance
  subscriber signals runs by that key.

Both `documents.finding.ingest` and `legal_review.matter.release` are new
workflow-safe candidates without `defaultEnabled`, so a tenant must enable them
in the workflow command policy (`/api/workflows/command-settings`). The example seed enables them for
demo tenants (keeping any grandfathered commands the tenant already ran). The
workflow user also needs `documents.edit` + the editor tier on the document, and
`legal_review.matters.manage`.

## 3. Waiting for clearance

`subscribers/review-cleared.ts` listens to `documents.review.cleared`
(`{ documentId, reviewId, decidedByUserId, tenantId, organizationId }`). The
event is a level-change notification, so the handler:

1. confirms the latest review still has zero open blocking findings
   (`countLatestReviewOpenBlocking`) and ignores stale or repeated events;
2. sends `documents_review_cleared` to runs parked under
   `legal_review:<documentId>` — the run then releases the matter itself;
3. when no run was waiting, releases the document's open matters directly.

`releaseLegalMatter` is idempotent: only `requested`/`review` matters move to
`released`, so repeats are no-ops.

## 4. The matter header

The documents page renders
`<InjectionSpot spotId="detail:documents.document:header" context={{ documentId, document, summary }} />`.
The widget (feature `legal_review.matters.view`) loads the matter with
`GET /api/legal_review/matters?documentId=…` and renders nothing when there is
none. It shows the reference, counterparty, purpose, chips (jurisdiction ·
agreement type · paper), "Asked by" / "Assignee" with avatars (display names
resolved server-side through the auth principal service, so viewers do not need
`auth.users.list`) and the four-step tracker Requested → Review → Released →
Signing with a status line such as "Avery Lin is reviewing · due in 3 days".

## Try it

`seedExamples` (run by `yarn initialize` unless `--no-examples` is passed) adds
the demo data. For an organization that already exists, run:

```bash
yarn mercato legal_review seed-demo --tenant <tenantId> --org <organizationId>
```

It creates, once per organization:

- the `nda-standard` playbook with 12 rules (`lib/demoContent.ts`);
- four guidance notes, linked to the playbook as references;
- four sample agreements: red lines (`LG-2001`), a clean agreement on our paper
  (`LG-2002`), warnings only (`LG-2003`) and edge cases (`LG-2004`).

The seed creates no legal matter and starts no agent run. Open an agreement and
choose **Start legal review** above it: the dialog creates the matter, and the
`legal_review.matter.created` subscriber starts the review. The review runs the `legal_review_nda_review_v1` workflow with
correlation key `legal_review:<documentId>`. Decide the blocking findings in the
Changes panel and the matter moves to Released.

## Legal cases and legal meetings

Spec: `.ai/specs/2026-12-01-legal-cases-and-meetings-demo.md`.

- A **legal case** (`LegalCase`) belongs to one CRM company (`clientCompanyId` +
  `clientName` snapshot), has a description, a responsible lawyer, a practice
  area, a status (`intake` → `in_progress` → `in_review` → `closed`) and an
  optional source meeting (`sourceInteractionId`, a CRM interaction id).
- Documents are attached as legal matters with `caseId`
  (`POST /api/legal_review/cases/{id}/documents`, command
  `legal_review.cases.attach_document`, undoable). One matter per document, so
  each document has its own review.
- Case documents are **not** reviewed automatically: the
  `legal_review.matter.created` subscriber skips matters with a `caseId`.
  "Run AI review" (`POST /api/legal_review/matters/start-review`, command
  `legal_review.matter.start_review`) calls the same `startNdaReviewForMatter`
  and in-process runner (`lib/reviewRunner.ts`) as the subscriber, and moves the
  case to `in_review`.
- `GET /api/legal_review/cases/{id}/documents` returns each document with its
  matter stage and the latest review's open finding counts, plus the source
  meeting when the caller may view CRM interactions.
- The **Legal meeting** event type (`legal_meeting`, base kind `meeting`) is
  contributed by an injection widget and registered in `calendarEventTypeRegistry`
  from `di.ts` (so CLI processes accept it too). The panel wrapper renders the
  default fields plus the linked case (found by `sourceInteractionId`) with
  **Open case** and **Open review**, or lets the user link one of the client's
  cases / create a new case from the meeting.
- The meeting does not carry the case in `linkedEntities`: the customers
  validator only accepts `company | deal | offer | resource | person` there.
- The document page header also offers **Run AI review** while a matter is
  still `requested`.

### Demo data

`seedExamples` and `yarn mercato legal_review seed-demo --tenant … --org …`
also seed the law-firm demo (once per organization, keyed by case
`LC-2026-0142`; every other record is matched by name, title or email first).
All names are fictional and all domains use `.example`:

- **The firm (Whitfield Marsh LLP)** — demo users with staff profiles:
  Eleanor Whitfield (Partner, Commercial & Technology), Marcus Bennett (Senior
  Associate, Commercial Contracts), Priya Raman (Paralegal, Legal Operations).
  Their staff profiles share the planner rule set "Whitfield Marsh office hours"
  (Monday to Friday, 08:30 to 18:30, in the seed timezone), so the calendar's
  availability check shows them as available for every demo meeting. The seed
  also adds it to an organization that already has the demo case.
  They are created through `auth.users.create` with role `employee` and a random
  password (they are display identities, not login accounts); the existing
  admin/employee demo accounts are unchanged.
- **Clients** (CRM companies with industry, size, address, website, tags and
  contacts): Harbor Lane Analytics, Brightwater Logistics, Quillfeather Software,
  Northgale Freight Cooperative, Pinecrest Health Partners.
- **Eleven meetings** between two weeks ago and two weeks ahead (weekdays only),
  with agendas or minutes, locations or video links and participants. The past
  **Legal meeting** "NDA kick-off with Harbor Lane Analytics" carries the minutes
  with the action item to prepare the contract.
- **Cases**: `LC-2026-0142` Harbor Lane Analytics — joint analytics NDA (the
  demo case; sample NDA `LG-2001` plus our counter-draft, both unreviewed),
  `LC-2026-0137` Brightwater (`LG-2002`), `LC-2026-0129` Quillfeather (`LG-2003`),
  `LC-2026-0118` Pinecrest (`LG-2004`). Requester Eleanor Whitfield, assignee the
  responsible lawyer; matter references `<case>-D<n>`.

CRM, users and staff records go through their modules' commands. "Run AI review"
runs the agent under the identity of the user who clicks it.

Demo path: Customers → Calendar → previous week → "NDA kick-off with Harbor
Lane Analytics" → Edit → Legal case panel → **Open case** → Documents →
`LG-2001 · Mutual NDA · Harbor Lane Analytics` → **Run AI review** → the document
page shows "Review agent is analysing the document…", then the findings.

## Known limits

- A review with no blocking findings emits `documents.review.cleared` at ingest.
  If the subscriber handles it before the run parks on the wait step, no run is
  signalled; the subscriber then releases the matter directly and the run stays
  parked until it is cancelled or signalled again
  (`POST /api/workflows/signals` with the correlation key).
- The workflow is a database-seeded example rather than a code workflow
  (`defineWorkflow`), because code workflows do not model `INVOKE_AGENT`
  activities or outcome routes yet.

## Tests

- `__tests__/demo-seeds.test.ts` — demo content consistency, seed contents, idempotency.
- `__tests__/validators.test.ts` — matter input schemas.
- `__tests__/matter-header.test.ts` — header helpers, stage tracker, user labels.
- `__tests__/nda-review-workflow.test.ts` — the definition passes the workflows
  schema, outcome routing, whole-value ingest template, command enablement merge.
- `__tests__/case-validators.test.ts`, `case-client.test.ts`, `case-commands.test.ts`,
  `case-demo-seeds.test.ts` — case schemas, client helpers, commands, seed idempotency.
- `__integration__/TC-LEGAL-001.spec.ts` — matter CRUD, list by `documentId`,
  optimistic locking.
- `__integration__/TC-LEGAL-002.spec.ts` — case CRUD API, filters, optimistic locking.
- `__integration__/TC-LEGAL-003.spec.ts` — attach documents, case documents list, no auto review.
- `__integration__/TC-LEGAL-004.spec.ts` — company "Legal cases" tab and case page.
- `__integration__/TC-LEGAL-005.spec.ts` — Legal meeting panel in the calendar editor.
