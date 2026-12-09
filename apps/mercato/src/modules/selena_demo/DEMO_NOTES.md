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
- The inbound endpoint still returns `processInstanceId: null` (the process starts asynchronously in the worker).

## Commands

```bash
# passwords come from the environment (see apps/mercato/.env.example)
yarn mercato selena_demo seed      # idempotent
yarn mercato selena_demo status    # counts, workflow command enablement, AI provider
yarn mercato selena_demo inject PT-1
yarn mercato selena_demo approve PT-1   # completes the pending review task / communicator proposal (--reject to reject)
yarn mercato selena_demo reset     # delete demo-tenant business data, then seed
```
