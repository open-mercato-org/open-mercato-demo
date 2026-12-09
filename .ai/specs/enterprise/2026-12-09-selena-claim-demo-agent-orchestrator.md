# Selena "Winter Claim" Demo on Agent Orchestrator

> Status: **Draft — ready for implementation** · Source brief: `selena-demo-agent-orchestrator.md` (v1.0, 2026-12-09, PL) · Branch: `feat/claim-demo-agent-orchestrator`
> Deadlines: **Phase 1 (teaser) — Fri 2026-12-11, online** · **Phase 2 (full) — 2026-12-21/22, Wrocław, live with the CEO**

## 📝 TLDR
Selena Group (construction chemicals; Microsoft Dynamics + Pimcore) wants proof that agents deliver fast, tangible value while the parts of a process that must stay deterministic stay deterministic. Open Mercato already has every building block (warranty claims, WMS lots, Agent Orchestrator processes with milestones, typed proposals, disposition, Caseload, Traces, audit) but nothing ties them into a manufacturer's warranty desk. We will add a self-contained app module **`selena_demo`** that seeds a fictional Selena world into its own tenant, injects fixture claim emails, runs a **`claim_handling`** process (Researcher → Decider → named rule gate R1–R9 → human → Communicator → OM commands) and, for the full demo, a deterministic **lot-cluster rule** that starts a **`lot_quality_alert`** process. Principle: **LLM proposes, OM disposes.**

## 📝 Overview
Three acts, one storyline:

| Act | Fixture(s) | What the audience sees | Rule that matters |
|---|---|---|---|
| 1 — Portugal | PT-1 | Portuguese email → evidence (summer foam, −6 °C at install) → "rejected: application error" → reply in Portuguese + winter-foam goodwill → one-click approval | R4 / R7 |
| 2 — Agent boundary | PL-1 | Strategic customer, value > 2 000 EUR → gate refuses auto-execution, routes to the Quality Manager → QM logs in and decides | R2 + R3 |
| 3 — Lot cluster | RO-1, PL-2, PT-2 | Same lot from 3 countries at correct temperatures → deterministic cluster rule → `lot_quality_alert` → QA summary + lot block proposal → QM approves → lot on hold | Cluster rule, R9 |

Phase 1 (teaser) covers Acts 1–2. Phase 2 adds Act 3, the dashboard, historical claims and the business views of Traces / audit.

## 📝 Problem Statement
- Claims arrive in many languages from ~100 markets; a large share are application errors (summer foam used below +5 °C). Qualifying them by hand takes days and the reply is generic.
- A lot defect reported from several countries is invisible to any single advisor.
- The buyer explicitly distrusts "the agent decides everything": the demo must show *where* hard rules overrule the agent, by name, and that every change is attributable (who proposed, which rule fired, who approved, which command ran).
- Existing AO demos (deal health check, refund triage) do not speak to a manufacturer's warranty desk.

## 📝 Proposed Solution
One app module, `apps/mercato/src/modules/selena_demo`, holding everything demo-specific; two small, additive, upstream-friendly core changes; no changes to AO internals.

**Reused as-is:** `catalog` (products, attachments), `customers` (distributors, contacts, addresses, a `segment` custom field), `sales` (invoices, credit memos), `wms` (`InventoryLot.status = hold`, balances), `warranty_claims` (claims, lines with `lotNumber`, transitions, rejection-reason dictionary, credit memo / replacement order bridges, timeline), `workflows` (definitions, `INVOKE_AGENT`, `USER_TASK` with `assignedToRoles`, milestones), AO (process definitions + milestones, native agents with `agentType`, typed proposals, `DispositionService`, custom integrity checkers with `holdsAutoApproval`, Caseload, Traces, audit), `ai_assistant` Azure adapter (Foundry), `notifications`, `dashboards`, `translations`.

**Added in core (additive, Q3):** `warranty_claims/workflows.ts` and `wms/workflows.ts` registering workflow-safe commands, so processes and agent proposals can execute them through the effector. Neither flag uses `defaultEnabled`; the demo seed enables them for its tenant. These ship as a separate small upstream PR (Phase 0).

**Alternatives rejected:**
- *New claim statuses in core* — frozen enum, contract change (Q1). We map instead.
- *`business_rules` for the gate* — no aggregate/windowed conditions, not wired to AO disposition (Q2).
- *Replay mode* — skipped (Q4); see Risks for the live-model fallback.
- *`inbox_ops` intake* — extra LLM hop and a second proposal UI (Q5).

### Resolved decisions (from the skeleton's Open Questions, 2026-12-09)
| # | Decision |
|---|---|
| Q1 | Map demo statuses onto the existing enum + `rejection-reason` dictionary (table below). |
| Q2 | Gate rules R1–R9 are AO **custom integrity checkers** registered by `selena_demo`, evaluated per proposal, shown by rule name on the proposal card. |
| Q3 | Additive `workflows.ts` in `warranty_claims` and `wms`. |
| Q4 | **No replay mode.** Live model only (Azure AI Foundry preferred, any configured provider as fallback). |
| Q5 | Demo inbox creates claims directly from fixtures via `warranty_claims.claim.create`. |
| Q6 | Separate tenant `Selena Demo` with 3 organizations and 3 users. |
| Q7 | One spec, Phase 1 = teaser, Phase 2 = full demo. |
| Q8 | Cluster threshold configurable, default **3**; R8 auto-execution shown but **off by default**; backup variant B **out of scope**. |

### Status mapping (Q1)
| Decider `proposedStatus` | OM effect (via `warranty_claims.claim.transition`) |
|---|---|
| `rejected_application_error` | `in_review → rejected`, `rejectionReasonCode = application_error` (new dictionary value seeded by `selena_demo`) |
| `accepted` | `in_review → approved` |
| `lab_test_required` | stays `in_review`; `warranty_claims.claim.escalate` + lab task (transition `in_review → inspecting` is not allowed by `CLAIM_STATUS_TRANSITIONS`) |
| `need_more_info` | `in_review → info_requested` |

The claim list and detail show the mapped label (e.g. "Rejected · Application error"), so the audience sees the brief's vocabulary.

**Claim lifecycle into the process.** Inbound creates the claim (`draft`) and submits it (`submitted`); the process starts on `warranty_claims.claim.submitted`, not `claim.created`. Its Intake step runs `warranty_claims.claim.transition` `submitted → in_review`, so every mapping above starts from `in_review`. The seed turns **off** claim auto-approval on submit in the demo tenant's `warranty_claims` settings. `claim.transition` enforces optimistic locking: every effect reads the claim's current `updatedAt` right before it runs and passes it on.

## 📝 Architecture

```mermaid
flowchart LR
  Inbox["Demo inbox page / POST inbound-email / CLI inject (NEW)"] -->|warranty_claims.claim.create + submit| Claim[(warranty claim)]
  Claim -->|warranty_claims.claim.submitted| Trigger{{AO event trigger}}
  Trigger --> P1["process claim_handling (NEW definition)"]
  P1 -->|INVOKE_AGENT| R["claim_researcher (NEW)"]
  R -->|ClaimEvidence| D["claim_decider (NEW)"]
  D -->|ClaimDispositionProposal| Gate["Gate R1–R9 = custom integrity checkers (NEW)"]
  Gate -->|block / hold + approver role / auto| Disp["DispositionService + USER_TASK (existing)"]
  Disp -->|approved| Eff["executeProposal → workflow-safe commands (existing + NEW registrations)"]
  Eff --> C["claim_communicator (NEW)"]
  Claim -->|created/updated| Cluster["lot-cluster subscriber (NEW, deterministic)"]
  Cluster -->|selena_demo.lot_cluster.detected| P2["process lot_quality_alert (NEW, Phase 2)"]
```

Takeaway: every new piece is a module-level contribution (agents, tools, checkers, process definitions, subscribers, pages) plugged into existing AO and workflow extension points; the only core edits are the two `workflows.ts` registrations.

### Module layout (`apps/mercato/src/modules/selena_demo`)
- `index.ts`, `acl.ts` (`selena_demo.view`, `selena_demo.inbox.send`, `selena_demo.manage`), `setup.ts` (role features; no automatic seeding — seed is explicit), `cli.ts`, `events.ts`, `i18n/{en,pl}.json` (+ `de/es/ko` copies of `en` to keep i18n sync green).
- `seed/` — `products.ts` (single file, easy to swap for Tytan data), `customers.ts`, `lots.ts`, `invoices.ts`, `historicalClaims.ts` (Phase 2), `datasheets/*.md`.
- `fixtures/claims/*.json` (PT-1, PL-1, RO-1, PL-2, PT-2), `fixtures/weather.json`.
- `ai-tools.ts` — read-only tools + nothing that writes.
- `ai-agents.ts` — `claim_researcher` (researcher), `claim_decider` (decision_maker), `claim_communicator` (action); Phase 2: `lot_quality_researcher`, `lot_quality_actions`.
- `lib/gate/` — pure rule functions R1–R9 + `integrityCheckers.ts` registering them.
- `lib/cluster.ts` — pure cluster detection; `subscribers/lot-cluster.ts`.
- `workflows.ts` — `selena_demo.claim-handling` and `selena_demo.lot-quality-alert` workflow definitions, plus the demo-only workflow-safe commands (`selena_demo.goodwill.grant`, `selena_demo.customer_reply.record`).
- `backend/selena-demo/{inbox,how-it-works,dashboard}` pages; widgets injected into the warranty claim detail (Evidence panel, original + translated email, milestone bar) and list (country flag, lot, milestone, "waiting for me").
- `DEMO_NOTES.md` — module-name mapping from the brief + any AO gaps found.

### Agents and tools
Read-only tools (all tenant/org scoped, Zod input schemas, every fact returned with a `source { type, ref }`):

| Tool | Reads |
|---|---|
| `selena_demo.get_claim` | claim, lines, original email body, attachments |
| `selena_demo.find_customer` | CRM company by email domain or name: segment, country, language, city |
| `selena_demo.find_invoice` | invoice by number + customer: lines, SKU, lot, dates |
| `selena_demo.get_product` | product by SKU + technical data sheet text |
| `selena_demo.get_lot` | lot: production date, locations, balances, status |
| `selena_demo.get_weather` | deterministic mock from `fixtures/weather.json` (city, date) — labelled "source: weather (mock)" |
| `selena_demo.list_claims_for_lot` | other claims on the lot within N days |
| `selena_demo.list_claim_statuses` | allowed demo statuses + their OM mapping |

Outputs: `ClaimEvidence`, `ClaimDispositionProposal`, `CustomerReplyProposal`, `GoodwillDiscountProposal`, `CreditNoteProposal`, `ReplacementOrderProposal`, `TaskProposal`; Phase 2: `LotBlockProposal`, `QualitySummaryProposal` — Zod schemas exactly as in brief §7, in `data/validators.ts`. Rationale in Polish for the advisor; customer reply in the customer's language with a Polish translation alongside.

Model: AO native runner with the `ai_assistant` provider configured for the tenant; Azure AI Foundry preferred (`azure` adapter), any configured provider otherwise. Prompts pin temperature low and require tool use before proposing (AO `tool_consulted` integrity rule).

### Gate (R1–R9)
One implementation, three consumers:
- **`lib/gate/rules.ts`** — pure functions `(evidence, proposal, settings) → { ruleId, fired, effect, reasonCode, facts }`. `facts` carries the numbers (value, threshold, temperatures, range) for display.
- **AO custom integrity rules** — one rule per R-number (`selena_r1` … `selena_r9`) declared on `claim_decider` (and on `claim_communicator` for R6), each registered checker calling its pure function on the run's output + the evidence in the run input. The effect is the rule's **static `onViolation`** (`block` for R1/R7, `flag` + `holdsAutoApproval` for R2–R6/R9). Reasons are codes matching `^[a-z0-9_.:-]{1,64}$` (e.g. `r2_value_over_threshold`), never free text.
- **Gate-summary workflow step** (`selena_demo.gate.evaluate`, a demo workflow-safe command) — runs the same functions after the Decider and writes `{ route: 'blocked'|'advisor'|'quality_manager'|'auto', fired: [...] }` into the process context.

| Effect | Integrity outcome | Workflow route |
|---|---|---|
| `reject` (R1, R7) | `block` — the run's proposal is not executable | R1 → `need_more_info` path. R7 → explicit loop back to the Decider **once** with the fired rule in its input; a second R7 → manual review task |
| Human approval (R2, R3, R5, R6 → Quality Manager; R4 → Technical Advisor) | `flag` + `holdsAutoApproval` | `SWITCH` on `route` to one of **two `USER_TASK` steps**, authored with `assignedToRoles: ['quality_manager']` or `['technical_advisor']` (roles are static per step; they cannot be computed at runtime) |
| `hold_close` (R9) | `flag` + `holdsAutoApproval` | Closure step waits for the lot alert's QA decision |
| `auto_allowed` (R8) | no violation | Auto path only when demo setting `autoExecute` is on (default off); otherwise the advisor task |

**Where rule names show.** AO Caseload has no injection spot on the proposal card today, so the readable gate result ("R2: value 3 120 EUR > 2 000 EUR · R3: strategic customer — Quality Manager approval required") is rendered by the **selena_demo Gate panel** on the claim detail, from the gate-summary output, with reason codes mapped to i18n labels. The Caseload card still shows the codes it already renders. An additive AO spot on the proposal card is recorded in `DEMO_NOTES.md` as a gap candidate, not implemented here.

### Lot cluster (Phase 2)
`subscribers/lot-cluster.ts` on `warranty_claims.claim.created|updated`: count claims whose lines carry the same `lotNumber`, created in the last `windowDays` (default 30), from ≥ `minCountries` (default 2) distinct customer countries, excluding `rejected` + `application_error`; threshold `minClaims` (default 3, demo setting). On hit: if an active `lot_quality_alert` process exists for the lot, attach the claim to it; otherwise emit `selena_demo.lot_cluster.detected { lotNumber, claimIds[], countries[] }`, which the `lot_quality_alert` AO event trigger consumes. Idempotent per (lot, claim).

## 📝 Data Model
**No new tables in Phase 1.** Demo state lives in existing entities:
- Customer segment: custom field `selena_segment` (`standard|strategic`) on companies, declared in `selena_demo/ce.ts`.
- Original email + language + translation: claim description + a `warranty_claims` timeline event / comment authored by the system; evidence and proposals live in AO run/proposal records.
- Demo settings (`clusterMinClaims`, `clusterWindowDays`, `clusterMinCountries`, `autoExecute`, `forceWrongProposal` for the R7 demo): module config via `configs` (no table).
- Inbox status per fixture: derived from the claim found by `externalReference = fixture id`.
- Reset: there is no generic "wipe a tenant" helper. `reset` uses **delete-and-recreate the demo tenant**: tenant-scoped, parameterized deletes over the module tables touched by the demo (claims + lines + events, AO runs/proposals/process and workflow instances, sales documents, WMS lots/balances, CRM, catalog, attachments, index rows), in reverse dependency order inside one transaction, then `seed`. The table list lives in one file (`lib/resetTables.ts`) with a test asserting every listed table has `tenant_id`. Step 3 first checks whether core offers a tenant-delete path; if so, it is used instead.

Phase 2 adds no tables either; dashboard KPIs are computed from claims, proposals and sales documents in the demo tenant.

## 📝 API Contracts
| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/selena_demo/inbound-email` | body `{ fixtureId }` or `{ from, subject, body, language?, attachments? }` → `{ claimId, processInstanceId? }`; requires `selena_demo.inbox.send`; zod-validated; tenant-scoped |
| `GET` | `/api/selena_demo/inbox` | fixtures with derived status (`not_sent / in_progress / waiting_for_me / closed`) |
| `GET` | `/api/selena_demo/dashboard` | Phase 2 KPIs |

CLI (`yarn mercato selena_demo …`): `seed` (idempotent; creates tenant, orgs, users with passwords from env/`.env.example` placeholders, never hardcoded), `reset` (deletes and reseeds the demo tenant's data), `inject <fixture-id>`, `status`.

Workflow-safe command registrations (Q3):
- `warranty_claims/workflows.ts`: `warranty_claims.claim.transition`, `warranty_claims.claim.comment`, `warranty_claims.claim.escalate`, `warranty_claims.claim.create_credit_memo`, `warranty_claims.claim.create_replacement_order` — each with its existing manage feature.
- `wms/workflows.ts`: `wms.lots.update` (status `hold`).
- `selena_demo/workflows.ts`: `selena_demo.goodwill.grant` (records a goodwill offer — a promotion code for FOAM-PRO65-W if `promotions` supports per-customer codes, otherwise a CRM note + notification), `selena_demo.customer_reply.record` (stores the approved reply on the claim timeline + notification; no real email, per non-goals).

Events: `selena_demo.lot_cluster.detected` (`excludeFromTriggers: false`), `selena_demo.inbox.sent` (`clientBroadcast: true`). The live milestone bar listens to the existing `workflows.instance.milestone_reached` and AO process events; step 6 verifies they are `clientBroadcast` and, if not, the module emits its own `selena_demo.claim.milestone_reached` (`clientBroadcast: true`) from a subscriber.

## 📝 UI/UX
1. **Demo inbox** (`/backend/selena-demo/inbox`): fixture cards (flag, customer, language, subject, one-line preview), "Send" button, live status badge. This is what the audience sees trigger the process.
2. **Claim list** (existing page + injected columns): number, customer, country flag, product, lot, status (mapped label), current milestone, "waiting for me" badge.
3. **Claim detail** (existing page + injected widgets): milestone bar (done / current / future, live via DOM event bridge — no reload); Evidence panel (each fact with a source link: invoice, data sheet, weather mock); original email + Polish translation; Proposals panel = AO proposal cards with gate results by rule name and Approve / Edit / Reject; `CustomerReplyProposal` shows customer-language text and Polish side by side, editable before approval.
4. **Lot quality alert** (Phase 2): milestones, countries list with claim counts, agent QA summary (PL/EN), lot block proposal with locations and quantities.
5. **Traces** (existing): Phase 2 adds a business summary on top ("checked invoice, data sheet, weather; proposed X") with technical detail collapsed — via widget injection.
6. **Audit log** (existing): filter by claim shows proposal → gate result → human decision → command.
7. **How it works** page: the agent-vs-determinism map from brief §3.
8. **Dashboard** (Phase 2, labelled "demo data"): avg time to decision, share rejected as application error, credit notes avoided, active lot alerts, goodwill sales value.

All strings via i18n, PL + EN. Dialogs: Cmd/Ctrl+Enter submit, Escape cancel. DS tokens only.

## 📝 Edge Cases & Failure Scenarios
| Scenario | Behavior |
|---|---|
| Model slow / unavailable during the live demo (no replay — Q4) | Run fails → AO creates a manual-review task; the presenter switches to the **pre-run claims** (see Risks). Process never half-applies a change. |
| Researcher cannot find invoice or lot | `missingData` filled; Decider proposes `need_more_info`; R1 blocks `accepted` without a lot. |
| Decider proposes rejection that contradicts the temperature evidence | R7 blocks; demo toggle `forceWrongProposal` reproduces it on demand. |
| Same fixture sent twice | Inbound is idempotent on `externalReference = fixtureId` unless `reset` ran; the second click opens the existing claim. |
| Cluster subscriber runs concurrently for two claims of the same lot | Attach-or-create guarded by the active-alert lookup inside one transaction; at most one active alert per lot. |
| Approver lacks the required role | The QM-only `USER_TASK` is not listed and not actionable for the Technical Advisor (asserted in the integration test). |
| Workflow-safe commands disabled for the tenant | Effector refuses; seed enables them for the demo tenant; `selena_demo status` reports it. |
| Weather mock has no entry | Tool returns `null` + source "weather (mock): no data" → `missingData`. |

## 📝 Risks & Impact Review
| Risk | Severity | Area | Mitigation | Residual |
|---|---|---|---|---|
| No replay mode: a live-model failure on stage | High | demo | Pre-run each act's claims on the morning of the demo with `inject` so completed instances (with Traces) exist; demo checklist with a provider health check (`selena_demo status`); Foundry + a second provider configured | Medium — a live failure costs ~1 min to switch to the pre-run claim |
| Model output varies between runs | Medium | demo | Low temperature, strict Zod outputs, `tool_consulted` rule, deterministic tools and weather; rehearse twice after `reset` | Low |
| Phase 1 deadline (2 days) | High | delivery | Phase 1 cut to Acts 1–2, rules R2/R3/R4/R7, Communicator for PT-1 only, no list columns, no dashboard, no historical claims, manual live acceptance run; separate tenant (Q6) kept, so seed/reset is the largest Phase 1 item — start it first | Medium-High |
| Core `workflows.ts` additions | Low | `warranty_claims`, `wms` (contract: workflow-safe command ids become ADDITIVE surface) | Additive only, no `defaultEnabled`, tests per registration; shipped as its own upstream PR (Phase 0) | Low |
| Caseload doesn't show checker reasons by rule name | Medium | AO UI | Proposal-facts widget slot; gap documented in `DEMO_NOTES.md` | Low |
| Seeded users' passwords | Medium | security | Read from env (`SELENA_DEMO_*_PASSWORD`) with placeholders in `.env.example`; never committed | Low |
| Fictional data mistaken for Selena data | Low | reputational | "Demo data" label on dashboard; Dynamics stub labelled "source: Dynamics (stub)" | Low |

Reversibility: `reset` restores the pre-demo state; every executed effect is a command with undo where the command supports it (claim transitions, lot status); goodwill and replies are timeline records.

## 📋 Phasing
- **Phase 0 — Core registrations (separate small upstream PR):** `warranty_claims/workflows.ts`, `wms/workflows.ts`. Contract surface, so it does not ride on the demo branch; the demo branch cherry-picks it until it merges.
- **Phase 1 — Teaser (due 2026-12-11):** module skeleton, seed/reset (no historical claims), inbox + PT-1/PL-1, `claim_handling` with milestones, Researcher + Decider, Communicator **for PT-1 only** (`CustomerReplyProposal`), gate R2/R3/R4/R7, two approval tasks, Gate + Evidence panels and milestone bar on claim detail. **Not in Phase 1:** list columns, How-it-works page, automated live-model test (a manual live run is the acceptance check).
- **Phase 2 — Full demo (due 2026-12-21):** remaining rules R1/R5/R6/R8/R9, goodwill + credit note + replacement proposals, RO-1/PL-2/PT-2, cluster rule + `lot_quality_alert`, lot block, business Traces summary, audit filter, historical claims, dashboard, How-it-works page, two full rehearsals after `reset`.

## 📋 Implementation Plan

### Phase 1 — Teaser
1. **Repo mapping.** Write `selena_demo/DEMO_NOTES.md`: brief names → repo modules (`warehouse` → `wms`, statuses per Q1), confirm Caseload renders custom-checker reasons and `USER_TASK` role assignment from a workflow step. *Test:* n/a (doc); gaps listed.
2. **Module skeleton.** `index.ts`, `acl.ts`, `setup.ts`, `i18n`, `ce.ts` (`selena_segment`), registered in `modules.ts`; `yarn generate`. *Test:* app builds, module loads.
3. **Seed + reset CLI.** Tenant, 3 orgs, 3 users (env passwords), 12 products + data-sheet attachments, 5 customers with contacts/addresses, 4 lots with balances in PL/PT/RO, 60-day invoices with correct SKU/lots, `application_error` rejection reason, workflow-safe commands enabled. *Test:* unit tests for seed builders; running `seed` twice yields the same counts; `reset` then `seed` restores them.
4. **Core workflow-safe registrations (Phase 0, separate PR).** `warranty_claims/workflows.ts`, `wms/workflows.ts`. *Test:* registry test asserting ids + features; existing module tests green.
5. **Inbox + inbound.** Fixtures PT-1/PL-1, `POST /api/selena_demo/inbound-email`, `GET /inbox`, CLI `inject`, inbox page. *Test:* API unit test (idempotent on fixture id, tenant-scoped, ACL); integration test creates a claim from PT-1.
6. **`claim_handling` process.** Workflow definition with milestones (Intake, Analysis, Proposal, Decision, Communication, Closure), Intake transitioning `submitted → in_review`, AO process definition with a `warranty_claims.claim.submitted` event trigger filtered to the demo tenant; confirm milestone events reach the browser. *Test:* injecting PT-1 starts exactly one process instance and the claim is `in_review`; milestones advance.
7. **Read-only tools + Researcher.** Tools with sources, weather mock, `claim_researcher` with `ClaimEvidence` output. *Test:* tool unit tests on seeded data; schema test for `ClaimEvidence`.
8. **Decider + gate R2/R3/R4/R7.** `claim_decider`, pure rule functions, one custom integrity rule per R-number, `selena_demo.gate.evaluate` step, `SWITCH` to the advisor or QM `USER_TASK`, R7 single retry loop. *Test:* unit tests per rule (fires / doesn't fire / boundary values); workflow test that each route reaches the right task; R7 with `forceWrongProposal`.
9. **Communicator + claim-detail widgets.** `CustomerReplyProposal` for PT-1 (Portuguese + PL), `selena_demo.customer_reply.record`, status transition on approval (with `updatedAt`), injected Gate panel, Evidence panel, email + translation, milestone bar. *Test:* UI unit tests for widgets; integration test with a stubbed agent result covering approve → transition → reply recorded; manual live run of PT-1 produces `rejected_application_error` and a Portuguese reply.
10. **Teaser rehearsal.** `reset` → Act 1 → Act 2 twice; record timings; pre-run claims for the fallback. *Test:* checklist in `DEMO_NOTES.md`.

### Phase 2 — Full demo
11. **Remaining rules R1/R5/R6/R8/R9 + `autoExecute` setting.** *Test:* unit tests per rule; R8 path executes without a click only when the setting is on.
12. **Remedy proposals.** `GoodwillDiscountProposal` (`selena_demo.goodwill.grant`), `CreditNoteProposal`, `ReplacementOrderProposal`, `TaskProposal` executed via the registered commands. *Test:* effector integration tests per proposal type.
13. **Act 3 fixtures + cluster rule.** RO-1, PL-2, PT-2; `lib/cluster.ts` + subscriber + event; settings. *Test:* unit tests (threshold, window, country count, exclusion, attach-vs-create, concurrency guard).
14. **`lot_quality_alert` process.** Workflow + process definition (Detection, Summary, Actions, QA decision, Execution), `LotBlockProposal`, `QualitySummaryProposal` (PL/EN), per-proposal QM approval, `wms.lots.update` to `hold`, R9 on linked claims. *Test:* integration test: three injected claims start exactly one alert; lot status changes only after approval.
15. **Business views.** Claim list columns, Traces summary widget, audit filter by claim, How-it-works page. *Test:* widget unit tests.
16. **History + dashboard.** ~15 closed historical claims in seed; dashboard KPIs API + page labelled demo data. *Test:* KPI calculation unit tests on fixed data.
17. **Dress rehearsal.** Full §10 script twice after `reset`, under 15 minutes; pre-run fallback claims. *Test:* checklist signed off in `DEMO_NOTES.md`.

## 📝 Integration Coverage
- API: `POST /api/selena_demo/inbound-email`, `GET /api/selena_demo/inbox`, `GET /api/selena_demo/dashboard`.
- UI: inbox send → claim detail milestones; proposal approve (Technical Advisor) and QM-only approve (PL-1); lot alert approve (Phase 2).
- Self-contained: tests create their own fixtures through the API and clean up; live-model tests are skipped without a configured provider.

## 📝 Out of Scope
Real Dynamics / Pimcore integration (stub labels only), real email intake (IMAP / Graph), real outbound email, real Selena data, replay mode (Q4), backup variant B (orders from email/PDF/Excel).

## 📝 Final Compliance Report
- Demo code isolated in `apps/mercato/src/modules/selena_demo`; core changes limited to two additive `workflows.ts` files.
- No direct ORM relations across modules; tools read through module APIs/query engine with tenant + org scoping.
- No agent writes directly: every change goes proposal → gate → disposition → workflow-safe command (auditable).
- i18n for all UI strings (PL + EN); DS tokens only; secrets from env.
- Open AO gap candidates are recorded in `DEMO_NOTES.md`, not patched into AO internals.

## 📝 Changelog
- 2026-12-09 — Skeleton with Q1–Q8; decisions recorded (Q4 changed from recommendation: replay skipped); full draft written.
- 2026-12-09 — Review fixes: trigger on `claim.submitted` + Intake `→ in_review`, auto-approve off; gate as one static rule per R-number with reason codes, two role-specific approval tasks, R7 retry loop; rule names shown in a demo Gate panel (no AO card spot exists); reset = tenant-scoped delete + reseed; broadcast events named; core registrations split to Phase 0 PR; Phase 1 trimmed.
