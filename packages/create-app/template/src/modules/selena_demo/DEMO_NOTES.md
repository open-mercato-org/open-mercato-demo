# Selena claim demo — implementation notes

Spec: `.ai/specs/enterprise/2026-12-09-selena-claim-demo-agent-orchestrator.md`.

## Brief → repository mapping

| Brief concept | Implemented with |
|---|---|
| Tenant "Selena Demo", country subsidiaries | One tenant, three organizations: Selena Polska (primary), Selena Iberia (PT + ES customers), Selena Romania. Each org has its own catalog copy, warehouse and documents; all money in EUR (tax 23 / 23 / 19). |
| Warehouse / production lots | `wms` warehouses (WRO-1, OPO-1, CLJ-1), location `A-01-01`, `wms_inventory_lots` + `wms.inventory.receive` balances. Lot `L2610-0733` was added for PL-1. |
| Products + datasheets | `catalog` product + variant per SKU, datasheet markdown attached via `attachments` (`seed/datasheets/*.md`). Summer foams state the +5°C minimum. |
| Distributors | `customers` companies (unencrypted idempotency keys: `source = 'selena_demo:<key>'`, `domain`), address, contact person. Custom fields `selena_segment` (strategic/standard) and `selena_language` (extra) on `customers:customer_company_profile`. |
| Orders / invoices | `sales.orders.create` + `sales.invoices.create`; invoice line metadata carries `{ sku, lotNumber }`. |
| Claim statuses | Frozen `warranty_claims` enum (`submitted` → `under_review` → `approved`/`rejected`/`resolved`…), mapped per spec Q1. |
| "Business rules" guardrails | Agent Orchestrator integrity checkers (later step), not the `business_rules` module. |
| Rejection "application error" | Dictionary entry `application_error` in `warranty_claims.warranty_claim_rejection_reason`, created per org. |
| Auto-approve | `warranty_claims.settings.save` with `autoApproveEnabled: false` per org, so every claim reaches the agent. |
| Inbound e-mail | `POST /api/selena_demo/inbound-email` / `yarn mercato selena_demo inject <id>` creates the claim directly (`warranty_claims.claim.create` + `claim.submit`), `externalRef = <fixtureId>`, `intakeMessageRef = selena-demo:<fixtureId>`. Idempotent on `externalRef`. No mailbox integration. |
| Weather | Static `fixtures/weather.json` (no live API). |
| Replay | Skipped; `reset` + `seed` gives a clean run instead. |

## Verification findings

1. **Caseload shows rule IDs, not reasons.** `ProposalOptionList.tsx` (lines ~170-185) renders a held-by-rules banner from `guardrailEvidence.ts#heldIntegrityRuleIds`; `ProposalFacts` reasoning shows only `ruleId`; the trace `GuardrailsCard` shows rule IDs and a holds-approval badge. A custom checker's violation message is not rendered, and there is no injection spot on `ProposalCard` or the caseload page. Rule IDs must therefore be self-explanatory (e.g. `selena.application_temperature`).
2. **USER_TASK assignment.** `assignedToRoles` is static per step; `assignedTo` is templated and falls back to roles (`workflows/lib/task-resolution.ts:144-190`, called from `step-handler.ts:958`). Visibility is by role **name** (`task-visibility.ts#hasRoleOverlap`, 193-212): assignee → claimant → role queue → `workflows.tasks.view_all`/superadmin. Demo roles are `technical_advisor` and `quality_manager`.
3. **Live refresh.** `workflows.instance.milestone_reached` and instance lifecycle events are `clientBroadcast` (`workflows/events.ts:66`), as are AO `process.execution.*`, `process.updated` and proposal events. The inbox page listens to these plus `selena_demo.inbox.sent`.
4. **No tenant delete.** `directory.tenants.delete` (`directory/commands/tenants.ts:192-243`) is a superadmin soft delete with no cascade and no CLI, so `reset` deletes business rows by `tenant_id` (`lib/resetTables.ts`) and re-seeds. Structural rows (tenant, orgs, users, roles, dictionaries, settings, module configs, field definitions, workflow definitions) are kept.
5. **No per-customer promotion codes.** `promotion_codes` has no customer field (only `usagePerCustomer`); targeting is via `customer_group` / `customer_order_history` rules.
6. **AO execution bypasses workflow-safe enablement.** `agent_orchestrator/lib/runtime/executeProposal.ts` maps action type → command through the caller's `actionCommandMap` and calls `commandBus.execute` directly. Workflow-safe registration and tenant enablement only gate the workflows `UPDATE_ENTITY` path (`activity-executor.ts:1095`). Feature checks of the executing actor still apply.
7. **Claim constraints.** Statuses are a frozen enum; channels `portal`/`staff`/`api`; there is no description field (e-mail goes to encrypted `notes`); `intakeMessageRef` is unique; a credit memo needs `claim.orderId` and only one per claim (`creditMemoAlreadyLinked`); `claim.transition` to `rejected` requires `rejectionReasonCode`.

## Known gaps

- Attachment `content` (extracted text) is not populated for datasheets; agents must read the file or the product description.
- `reset` removes attachment rows but leaves the stored files orphaned in storage.
- `claim.create_credit_memo` / `claim.create_replacement_order` are registered as workflow-safe although they create records (the safe-command guidance prefers updates); registered as the spec requires.
- The module is monorepo-only and is intentionally not mirrored into the create-app template.

## Phase 1 claim handling (steps 6–10)

- **Workflow per organization.** `workflow_definitions` is unique on `(workflow_id, version, tenant_id)`, so the seed materializes `selena_demo_claim_handling_{pl,iberia,ro}` through `workflowDefinitionAuthoring.upsertOwnedDefinition` (execution principal with `SELENA_CLAIM_WORKFLOW_GRANTED_FEATURES`). Each org gets its own process definition with an event trigger on `warranty_claims.claim.submitted` (`contextMapping claimId ← claimId`). The process definition row is written directly (idempotent upsert by tenant/org/workflowId).
- **Steps.** `intake` (start_review) → `analysis` (researcher, `evidence`) → `decide` (decider, `decision`; `gate.prepare` runs on the way in) → gate (`gate.evaluate`) → `advisor_review` / `qm_review` / `manual_review` USER_TASK → `apply` (status via `warranty_claims.claim.transition`) → `communicate` (communicator proposal, reviewed by `technical_advisor`) → `record_reply` → `closure`. Activities that run right after a completed review task or proposal execute as the person who completed it, so both demo roles hold `selena_demo.claims.process` (the feature the module's workflow-safe commands require); the workflow principal holds it too. The task form field is `approval` (a `decision` field would overwrite the decider output in context).
- **Decider output.** The decider returns a research-kind result (`ClaimDispositionProposal` in `data`), not an AO proposal: the human decision is the USER_TASK, and the integrity rules need the structured output. R2/R3/R4 flag, R7 blocks; a block records the attempt, loops back to the decider once with `gateFeedback`, then goes to `manual_review`. R8 is evaluated only by `gate.evaluate` (no integrity rule), gated by the `autoExecute` setting.
- **Proposal execution.** AO does not execute an approved proposal automatically inside a workflow, so `record_reply` (`selena_demo.customer_reply.record`) reads `context.proposalPayload` and writes the customer comment, the internal Polish translation comment and a `selena_demo.customer_reply.recorded` notification.
- **Manual review** applies the chosen status and closes without a customer reply.
- **Claim detail UI.** `warranty_claims` has no detail injection spot, so the claim-insight widget is injected into `backend:layout:top` and renders only on `/backend/warranty_claims/<id>`. Data comes from `GET /api/selena_demo/claims/<id>/insight`. Polish translations of the inbound e-mails are static fixture text.
- **Platform fix.** `agent_orchestrator/subscribers/process-event-trigger.ts` passed a stub container without `hasRegistration` to `processes.startExecution`, so no event trigger could start a process ("container.hasRegistration is not a function"). It now uses the event-bus container (stub kept as fallback, with `hasRegistration`); regression test added. Requires `packages/enterprise` rebuild for workers.
- `seed`/`reset` invalidate the tenant RBAC cache at the end; the cache is shared (SQLite, 5 min TTL) and would otherwise keep serving the old principal grants to workers.
- AI tools run from `.mercato/generated/ai-tools.generated.bundled.mjs`, recompiled only when the registry file changes. After editing tool code, delete the `*.bundled.mjs` files (or touch the registry) before restarting workers.
- Agent output schemas must list every property as required (OpenAI strict structured output); optional values are `nullable`. A test enforces this.
- The inbound endpoint returns `processInstanceId`: it polls for the process instance for up to 4 s (`SELENA_PROCESS_WAIT_MS`), because the process starts asynchronously in the worker. It returns `null` when workers are not running.

## Phase 2 (steps 11–17)

- **Gate rules.** `gate.evaluate` covers R1/R5/R6/R8/R9; R8 auto-executes only with the `autoExecute` setting. R6 (goodwill cap) is checked twice: on the communicator output by `communicatorGoodwillChecker`, and on the remedy plan by `selena_demo.remedy.gate`. The remedy gate also applies R5, so out-of-policy remedies go to `remedy_qm_review`.
- **Routing values must be produced on transitions.** The engine merges AUTOMATED step-activity output only into `stepInstance.outputData`, never into `instance.context`. The gate, remedy gate and closure check therefore run as activities on the transitions into `route` / `remedy_gate` / `closure_check`. Before this change, R9 never held a claim and R5 never routed to QM. A test enforces that no condition reads its own step's activity output.
- **Remedies.** `execute_remedies` reads `remedyApproval` via `workflowInstanceId`. A `{{context.remedyApproval}}` template fails the activity whenever the key is missing.
  - Goodwill is written to a `module_configs` ledger (`goodwill:<claimId>`).
  - Credit notes and replacement orders that cannot be created degrade to a claim comment plus `status: failed`.
  - Raw SQL timestamps must be converted to ISO before they are passed as optimistic lock tokens (`readIsoTimestampColumn`); otherwise `warranty_claims` rejects the input with `invalidInput`.
  - Agent task due dates fall back to today + 3 days when they are not `YYYY-MM-DD` (`resolveTaskDueDate`).
- **Seed fix.** `sales.invoices.create` drops `orderId`: the entity maps `order` as a ManyToOne, but the command assigns an unmapped `orderId`. The seed backfills `sales_invoices.order_id` with scoped SQL. Without it, claims have no `orderId` and replacement orders fail with `claim_without_order`. The core bug is unfixed.
- **Lot alerts.** The alert registry lives in `module_configs` (`lot_alert:<LOT>`) with an advisory lock (no new table), which allows at most one active alert per lot. The researcher and actions agents run as research outputs. The QM decides each proposal separately in ONE task with three fields (`lotBlock`, `qualitySummary`, `labTask`). Claims caught by R9 wait at `await_qa` and are released by a signal on execution.
- **Claim list columns** come from `GET /api/selena_demo/claims/facts` with a batched cell fetch. A response interceptor does not work because `normalizeClaimRow` strips unknown fields.
- **History.** The 15 `HIST-xx` claims are created via commands, then backdated with SQL. `claim.transition` never emits `claim.submitted`, so no AI process starts. Resolving a claim needs line dispositions, so `resolved`/`closed` are set in SQL.
- **AI provider flakiness.** OpenAI connect timeouts can fail an agent step after its retries. Separately, a model output once contained `\u0000`, which jsonb cannot store. The engine then left the run parked at `actions` with "resume failed". Use `retry` (all FAILED runs) or `retry <workflowInstanceId>` (one run parked on an agent step) to replay the step.

## Browser check (2026-12-10)

Fixed:
- Claims live in three organizations, but the admin's session starts in Selena Polska. Opening a claim from another org showed "Claim not found" (core claim detail and the insight API both need the claim's own org). The insight API now answers 409 `organization_mismatch` with the claim's org when the user may access it, and the widget switches the organization (same cookie the switcher writes) and reloads.
- The core claim page uses `notes` as its heading, so the whole e-mail rendered as a giant title. `notes` now holds the e-mail subject; the full e-mail is stored as the first internal claim comment (`From: …`) and `get_claim` reads it from there (falls back to `notes`).
- A failed agent step (OpenAI connect timeout) left the panel on "Analysis" with no signal. The panel now shows an error banner with **Retry** (`POST /api/selena_demo/claims/<id>/retry`, feature `selena_demo.claims.process`, reuses the CLI retry).
- Review tasks now carry `entityBindings` to the claim, so the task page shows "About what: Warranty claim → Open record" (registered through `registerTaskEntityAclRequirements` / `registerTaskEntityLinkBuilders` in `workflows.ts`, view requires `warranty_claims.claim.view`).
- The weather source chip no longer repeats "weather (mock)".
- New CLI `inspect <fixture>` prints what the agents' `get_claim` tool returns.

Known, not fixed here:
- **Dev workers do not hot-reload.** After any code change restart `yarn dev`, otherwise agents run old tool code (this produced a false "need more information" during the check).
- **Agent Orchestrator scopes 39 API routes to the user's home organization (`auth.orgId`)**, not the organization switcher. All demo users live in Selena Polska, so Caseload approve/reject of Iberia (PT-1, PT-2) and Romania (RO-1) proposals returns 409 "Record changed", and their run traces return 404. Polska proposals work. The CLI `approve` works for all orgs.
- Caseload's "Proposed decision" shows only the claim id, not the drafted reply; the claim panel shows the reply.
- The stock `sales.order-approval` code workflow starts on every seeded order and leaves 4 unassigned "Pending Approval" tasks (visible only to the admin's unfiltered Work Inbox, not to the advisor or QM) plus `UPDATE_ENTITY … not enabled` log noise. A disabled DB definition would shadow it only per organization, and the definition key is unique per tenant, so it cannot be silenced for all three orgs from the demo.
- Reassigning a task from the task page asks for a raw user id; the demo path is to sign in as the advisor or QM user.
- OpenAI connections from this machine fail intermittently (about 1 in 5 plain HTTPS requests hung for 15 s during the check); use **Retry** in the claim panel.

## Rehearsal checklist (dress run 2026-12-10, gpt via OpenAI, local queue workers)

| Step | Action | Observed |
|------|--------|----------|
| 1 | `reset` | about 1 min, 15 historical claims |
| 2 | `inject PT-1` → advisor task | about 37 s (researcher about 21 s, decider about 9 s); one OpenAI timeout recovered with `retry` |
| 3 | `approve PT-1` → communicator proposal | about 32 s |
| 4 | `approve PT-1` → completed, goodwill 8 % FOAM-PRO65-W | about 4 s |
| 5 | `inject PL-1` → QM task (R2+R3) | about 38 s |
| 6 | `approve PL-1` ×2 → accepted + replacement order | about 25 s + 4 s |
| 7 | `inject RO-1`, `PL-2`, `PT-2` → one alert on L2611-0457 (PL, PT, RO) | alert starts on the third claim; QA task after about 2 min 15 s |
| 8 | `approve` ×2 per claim → all three held at `await_qa` (R9) | about 50 s + 10 s |
| 9 | `approve-alert L2611-0457` → lot on hold in all three orgs, claims released and completed | about 4 s |
| 10 | `reset` | clean |

## Commands

```bash
# passwords come from the environment (see apps/mercato/.env.example)
yarn mercato selena_demo seed      # idempotent
yarn mercato selena_demo status    # counts, workflow command enablement, AI provider
yarn mercato selena_demo inject PT-1
yarn mercato selena_demo inspect PT-1   # what the agents' get_claim tool sees
yarn mercato selena_demo approve PT-1   # completes the pending review task / communicator proposal (--reject to reject)
yarn mercato selena_demo settings autoExecute=true   # show or change demo settings
yarn mercato selena_demo alerts    # lot quality alerts
yarn mercato selena_demo approve-alert L2611-0457 [--reject | --reject-lotBlock | --reject-qualitySummary | --reject-labTask]
yarn mercato selena_demo retry [workflowInstanceId]   # replay failed runs, or one run parked after an agent step
yarn mercato selena_demo reset     # delete demo-tenant business data, then seed (run from apps/mercato)
yarn mercato selena_demo clear-session [--apply]   # remove only what demo runs created; dry run without --apply
yarn mercato selena_demo seed-lead-process         # add the lead qualification process with two months of history
yarn mercato selena_demo kpi-history               # optional claim process history (not part of seed; clear-session removes it)
```

## Starting a demo again without a reset

`clear-session` removes what demo runs added on top of the seed and keeps the rest:
- **Removed:**
  - claims that are not seeded history (`external_ref` other than `HIST-*`), with their lines, events, attachments and search index rows;
  - every workflow instance in the tenant (the seed starts none), together with the agent runs, spans, tool calls, evals, guardrail checks, proposals, corrections, process instances and user tasks bound to one;
  - claim messages, the replacement orders and credit memos of the deleted claims, and their goodwill entries;
  - lot alerts, the goodwill customer note, reply translator runs and module notifications from the first demo activity on.
- **Restored:** held lots go back to `available`, and claim number sequences continue after the seeded history.
- **Also removed:** the optional claim process KPI history (`kpi-history`), so the claim agents show no runs, traces or process cases before the demo starts. `seed` no longer adds it.
- **Kept:** the seed, the lead process history, agent settings, process goals, roles, channels and audit logs.

Stop the queue workers first if a workflow task SLA timer is pending (`.mercato/queue/workflow-activities`); a timer for a deleted task fails harmlessly otherwise. Stored attachment files stay on disk.

## Lead qualification process (KPI showcase)

`seed-lead-process` (also part of `seed`) adds "Inbound lead qualification" to Selena Polska. It uses the example sales agents `deals.web_researcher`, `deals.company_researcher` with its sub-agent `deals.revenue_estimator`, and `deals.health_check`, with nine KPIs, a goal and a 4 % pipeline value model. Its workflow has no trigger and never runs.

It simulates 300 leads over about 62 working days, each run priced with the catalog rates of its model. Two changes are built into the history:
- **About 38 days ago:** the company researcher moves from claude-opus-5 to claude-sonnet-5-5, and cost per lead drops from about 0.16 to 0.095 USD.
- **About 24 days ago:** a playbook fix halves the edits and turns on auto-approval at 0.9 confidence.

Self-service, p95 time and correctness stay just under target, so the insights have something to explain. The seed is idempotent per lead key; to regenerate the history, delete the `selena_demo.lead_history:*` process instances and the runs, proposals and corrections with their workflow instance ids.

## UI pass (2026-12-10)

Patterns taken from the BizDev demo (`feat/bizdev-pipline`, commit 04e7f2a509), all module-local in `components/`:
`labels.ts` (tool, agent, command, rule and status labels; never show raw ids or enum values), `useSelenaFormatters.ts`, `SelenaStatusBadge`, `StorySection`, `NextStepCallout`, plus per-page folders `components/{audit,home,lot-alert}`.

- Claim panel: hero header with pills, next-step banner (agents working / waiting for advisor or QM / done / failed + Retry), stepper, decision card with confidence bar, rule chips, grouped evidence with source icons, e-mail side by side with the Polish translation.
- Audit: decrypted command log (`findWithDecryption` on `ActionLog`), summary tiles, agent run feed with tool sentences, vertical timeline.
- Inbox grouped by act with next-step callout; new status `waiting_for_person` (a review task is open for someone else).
- Dashboard grouped Speed / Quality / Commercial, claims by country; how-it-works as a pipeline of step cards; lot alert list and detail redesigned.

## Selena brand theme and claim-page decisions (2026-12-10)

- The Selena demo tenant gets the Selena look (navy `#0D237D`, blue accent `#2A4EEF`, Source Sans 3, 4 px corners) and the Selena logo as the organization logo (seeded attachment, native `logoUrl`) with a chamfered navy strip below it; primary buttons and icon tiles get the Selena diagonal corners. Other tenants keep the default Open Mercato theme. Two injection widgets apply it (`selena-theme` on `backend:layout:top`, `selena-brand` on `backend:sidebar:top`); `globals.css` is untouched.
- The font comes from Google Fonts, so the CSP must allow it: `OM_CSP_STYLE_ORIGINS=https://fonts.googleapis.com` in `apps/mercato/.env`. Without it the theme falls back to Arial.
- Review tasks and the drafted customer reply are approved or rejected directly on the claim page; the work inbox and Caseload are no longer needed for the demo.

## Editable reply draft (2026-12-10)

- While the reply waits for approval, "Edit the reply" turns both cards (customer language and Polish) into editable fields. Editing one side shows a hint on the other: the agent can translate it again.
- The translation runs the `selena_demo.reply_translator` object-mode agent (no tools, read-only) through `POST /api/selena_demo/claims/:id/reply-translate`. It persists nothing.
- Approving an edited draft disposes the communicator proposal as `edited` with the rewritten payload, so `customer_reply.record` stores the edited text. An unedited draft is disposed as `approved`.
- The agent registry is cached per process: after adding an agent, restart the dev server.

## Closing claims (2026-12-10)

- The workflow's Closure milestone runs `selena_demo.claim.close`. Rejected claims move to `closed`. Accepted claims with an executed remedy (replacement order or credit note) have their lines resolved, then move to `resolved` and `closed`. Claims waiting for the customer (`info_requested`), in lab review, or with a remedy that failed stay open, and a failure leaves an internal comment.
- On rejection the claim lines are denied (status rejected, disposition deny) before the claim moves to `rejected`; upstream locks lines once a claim is rejected.
- Claims finished before this change: `yarn mercato selena_demo close <WTY-number>`.
- The sidebar has extra bottom space in the Selena theme so the dev-mode Next.js badge does not cover the last item.

## Product images

`seed/images/<SKU>.png` are generated illustrations (not product photos). The seed attaches each one to its product and sets it as the main image (`defaultMediaId`/`defaultMediaUrl`). Re-running `yarn mercato selena_demo seed` backfills products that still have no main image and leaves ones that already have one alone.

## Lot alert: decide on the page, hold the lot right away

- The three proposal cards on `/backend/selena-demo/lot-alerts/<id>` each carry Approve / Reject. "Approve all" fills all three; "Save the QA decision" takes the QA task (claim or reassign to you, as on the claim page) and completes it with `{ lotBlock, qualitySummary, labTask, comments? }`. The task lives in the primary organization; from another organization the page says which one to switch to.
- "Put the lot on hold now" (Stock per warehouse) calls `POST /api/selena_demo/lot-alerts/<id>/block` → command `selena_demo.lot_alert.block_now`: holds the lot in every warehouse via `wms.lots.update`, adds an internal note to each linked claim, and leaves the QA task open. A later approved lot block skips lots already on hold. Needs `selena_demo.claims.process` and `wms.manage_inventory`.
