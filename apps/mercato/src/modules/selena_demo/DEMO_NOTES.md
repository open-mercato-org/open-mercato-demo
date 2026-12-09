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
- "Waiting for me" in the inbox depends on the workflow instance context carrying `claimId` (step 6).
- The module is monorepo-only and is intentionally not mirrored into the create-app template.

## Commands

```bash
# passwords come from the environment (see apps/mercato/.env.example)
yarn mercato selena_demo seed      # idempotent
yarn mercato selena_demo status    # counts, workflow command enablement, AI provider
yarn mercato selena_demo inject PT-1
yarn mercato selena_demo reset     # delete demo-tenant business data, then seed
```
