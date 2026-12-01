# BizDev Pipeline Demo — Umbrella Spec

> **Status:** Draft · **Date:** 2026-11-30 · **Branch:** `feat/bizdev-pipline` (from `main`)
> **Scope:** four OSS app modules + one app module that needs the enterprise Agent Orchestrator
> **Source requirements:** [`.ai/docs/bizdev-pipeline-requirements-iforai.pdf`](../docs/bizdev-pipeline-requirements-iforai.pdf) ("BizDev Pipeline requirements", iForAI, v1.0 Draft, November 2026). It defines REQ-01 … REQ-17, four rules, and an acceptance criterion.

## TLDR

**Key Points:**
- Build a demo app that takes a team from a **target segment** to a **booked call** and on to a **signed project**. **Agents** research companies on the live web, name champions and draft messages. **People** decide warmth, approve every message and send it themselves.
- The demo runs one record through all eight steps of the source flow. Those steps are strategy, company in, research, scoring, hook match, draft, approval, and log & convert. There is **exactly one human gate** before anything goes out.
- The work is split into **five units with one responsibility each**. The four domain modules know nothing about AI: a team can run the whole pipeline by hand. AI is plugged in only by unit 5, through events, read tools, workflow-safe commands and widget injection.

**Module map:**

| # | Unit | Kind | Responsibility | Spec |
|---|------|------|----------------|------|
| 1 | `bizdev_playbooks` | app module (OSS) | What we target and what we say. **Strategies** are versioned (segment, size, geography, target seats, dated triggers, score weights). The **hook library** holds proven cases with use-when / don't-use-when rules, labelled figures and a Live status. A deterministic **hook matcher** returns the reason a hook fired. | [`2026-11-30-bizdev-playbooks-module.md`](2026-11-30-bizdev-playbooks-module.md) |
| 2 | `prospects` | app module (OSS) | Who we target and how warm they are. It holds the prospect profile on CRM companies, **company facts** (source, date, confidence; Likely → confirm), and **seats** (champion + 2 backups). It also holds **team connections**, the **warmth ladder**, deterministic **Fit / Warmth / Timing scoring** with band and next action, ownership takeover and operator delegation, the CSV import, and the owner's ranked **work list**. | [`2026-11-30-prospects-module.md`](2026-11-30-prospects-module.md) |
| 3 | `outreach` | app module (OSS) | What we send and what happened. It holds **message drafts** with channel limits and the approval gate, plus the pipeline rules: no guess, labelled numbers, no pressure loops, text limits. It also holds the **touch log**, the 10-day follow-up and 3-strikes on-hold sweep, and the **booked call** event. | [`2026-11-30-outreach-module.md`](2026-11-30-outreach-module.md) |
| 4 | `delivery_projects` | app module (OSS) | After the call. Conversion glue onto the **existing CRM**: booked call → Lead (a deal at stage *Lead*) → Deal → won → Account (company lifecycle *customer*). It adds a new **Project** record with a team and milestones. | [`2026-11-30-delivery-projects-module.md`](2026-11-30-delivery-projects-module.md) |
| 5 | `bizdev_agents` | app module (needs enterprise AO) | **Glue only.** It has three code agents: **company scout** (live web), **company researcher** (live web) and **message drafter**. It defines the pipeline processes and workflows, golden eval cases, the agent/person audit view, and widgets injected into units 2–3. | [`enterprise/2026-11-30-bizdev-agents-module.md`](enterprise/2026-11-30-bizdev-agents-module.md) |

**Concerns:**
- **Live web only (D2).** The research and scout agents always search the real web. A run therefore needs a real LLM key, a configured `@open-mercato/web-research` adapter key, and network access. Results differ between runs. The demo script is written so it does not depend on *which* companies come back (see Risks).
- **No lead entity on `main`.** The lead funnel spec (`2026-04-03-customers-lead-funnel.md`) is not implemented. A Lead is therefore a CRM deal at stage *Lead* in a dedicated *BizDev* pipeline (D3).
- `main` has no scripted LLM provider and no `execute_approved_proposal` workflow function; both exist only on `develop`. This demo does not need either (D4, D7).

## Decisions (resolved 2026-11-30)

- **D1 — Placement:** units 1–5 are `@app` modules in `apps/mercato/src/modules/`. Unit 5 is enabled only with `OM_ENABLE_ENTERPRISE_MODULES` and `OM_ENABLE_ENTERPRISE_MODULES_AGENTS`, like `agent_examples`.
- **D2 — Web research: live only.** Agents use `agent_orchestrator.web_search` / `web_fetch`, backed by `@open-mercato/web-research` with one configured adapter (Tavily, Exa, SERP, Firecrawl or SearXNG). There is **no prepared or scripted fallback** in the product. Integration tests swap the adapter for a deterministic stub through DI. That is a test seam, not a demo mode.
- **D3 — Lead → Deal → Account → Project reuses the CRM.** Lead and Deal are one `customer_deals` row moving through a seeded *BizDev* pipeline: `Lead (call booked)` → `Qualified` → `Proposal` → won/lost. "A won Lead becomes a Deal" means the move from *Lead* to *Qualified*. **Account** is the company with `lifecycle_stage = 'customer'`, set on `customers.deal.won`. **Project** is a new record in `delivery_projects` with team and milestones. Implementing the upstream lead funnel is out of scope.
- **D4 — Agent runtime: code agents** (`defineAgent` in `ai-agents.ts`), for the same reason as the travel demo. File (OpenCode) agents cannot `@ref` `defineAiTool`s that live in `apps/**` modules (see `agent_orchestrator/AGENTS.md`, the "Never" rules).
- **D5 — Language:** everything is in English: seeds, hooks, drafts, agent output, reasons and UI.
- **D6 — Sending:** **a person sends, outside the app.** The demo performs no LinkedIn automation of any kind (the source puts it out of scope). The owner or operator copies the approved text, sends it on LinkedIn or by email, and clicks **Log as sent**. That creates the touch. No code path can send, connect, comment or post, so REQ-10 holds by construction, not by policy.
- **D7 — The approval gate lives in `outreach`,** not in Agent Orchestrator proposals. A draft is a domain record in status `pending_approval`; the owner or operator edits and approves it. Agent Orchestrator still provides the agent identity, traces, the confidence threshold for facts, and evals. This keeps "one human gate before anything goes out" in one obvious place.
- **D8 — Rules engine:** the hook matcher evaluates use-when / don't-use-when as **`business_rules` condition expressions**. It uses the module's own expression format and evaluator, `@open-mercato/core/modules/business_rules/lib/expression-evaluator`. The matcher evaluates leaf by leaf to produce the "reason it fired", because the engine itself returns only a boolean.
- **D9 — Warmth source:** "who on the team knows the person" comes from **team connections**. Each team member imports their own LinkedIn *connections export* CSV, a manual file export (no scraping), or adds connections by hand. The owner's ladder decision overrides the derived warmth.
- **D10 — People found on the web:** the researcher stores only public, professional data (name, title, company, public profile URL, source URL). It never fetches `linkedin.com` pages (the `web_fetch` domain denylist covers this). Person fields use the existing `customers` encryption maps.

## Overview

The source document describes a BizDev team of **Owners**, **Operators** and **Managers**, plus **Agents** that research, score, match and draft but never send. The demo shows that Open Mercato can host this pipeline using:

- the **CRM** (`customers`) for companies, people, owners, deals and interactions
- the **rules engine** (`business_rules` expressions) for hook matching
- the **Agent Orchestrator** for agent identity, live web research, traces and evals
- **audit logs** that record who acted and on whose behalf
- **dashboards** for the roll-up
- **MCP tools** for external access

New code is limited to what the platform lacks: strategies, hooks, facts, seats, connections, scoring, drafts, touches and projects.

## Problem Statement

1. Research, scoring and drafting are slow and inconsistent when done by hand. Agents can do them, but untrusted agent output must never reach a prospect.
2. Messages must be grounded: no confirmed facts and no Live hook means no message, and every number must come from a published case.
3. A strategy changes over time. Re-weighting must be traceable (versions) and must re-score the people it affects.
4. The path from booked call to project must not end in a separate tool. It must continue in the same system, with one audit trail showing who did what: an agent, or a person.

## Proposed Solution

### Requirement → capability matrix

| REQ | Level | Delivered by | Platform reuse | New |
|-----|-------|--------------|----------------|-----|
| REQ-01 strategy + versioning + re-score | must | `bizdev_playbooks` + `prospects` | forms version pattern (`forms_form_version`) | `bizdev_strategies`, `bizdev_strategy_versions`, `strategy_version.published` → re-score worker |
| REQ-02 companies by hand / file / agent | must | `prospects` + `bizdev_agents` | `customers` companies; AO `web_search` | prospect profile extension, CSV import, company scout agent |
| REQ-03 facts with source, date, confidence; Likely → confirm | must | `prospects` + `bizdev_agents` | AO traces | `prospect_company_facts`, confirm queue |
| REQ-04 up to 3 ranked seats, champion + backups | must | `prospects` | `customers` people + person↔company links | `prospect_seats` |
| REQ-05 warmth from team connections + ladder | must | `prospects` | `auth` users / `staff` | `prospect_team_connections`, ladder on `prospects` |
| REQ-06 Fit/Warmth/Timing, weighted score, band, next action | must | `prospects` | — | deterministic scorer |
| REQ-07 hook library, use/don't-use, Live | must | `bizdev_playbooks` | `business_rules` expression format | `bizdev_hooks` |
| REQ-08 rules match person→hook with reason; no match → no draft | must | `bizdev_playbooks` | `business_rules` evaluator | leaf-trace matcher |
| REQ-09 one message per channel within limits | must | `outreach` + `bizdev_agents` | AO structured output | `outreach_drafts`, channel limit table |
| REQ-10 nothing sent without approval; agents never send | must | `outreach` (D6, D7) | agent principal has no write features on drafts' approve | approval gate, no send path |
| REQ-11 touches; follow-up after 10 days; on hold after 3 unanswered | must | `outreach` | `customer_interactions` timeline mirror; `@open-mercato/scheduler` | `outreach_touches`, sweep job |
| REQ-12 one owner, takeover, operator delegation | must | `prospects` | `customer_entities.owner_user_id` | take-over + delegate commands |
| REQ-13 booked call → Lead → Deal → Account → Project | must | `delivery_projects` | `customers` deals/pipelines, `customers.deal.won`, `lifecycle_stage` | `delivery_projects`, members, milestones |
| REQ-14 audit trail: who did it, who set it in motion | must | all (commands) + `bizdev_agents` view | `action_logs` (`actor_user_id`, `on_behalf_of_user_id`), agent principals, `audit/by-instigator` | "Pipeline history" tab |
| REQ-15 owner ranked list; manager roll-up | must | `prospects` + `outreach` + `bizdev_agents` | `dashboards` widgets | work list page, roll-up widgets |
| REQ-16 MCP read/write under role permissions | should | every module's `ai-tools.ts` | `defineAiTool`, `yarn mcp:serve` | tool packs |
| REQ-17 agent evals on real cases | should | `bizdev_agents` | AO eval cases/runs/CLI | golden cases + `seed-evals` |

### The four rules → enforcement point

| Rule | Enforced in | How |
|------|-------------|-----|
| **No message on a guess** | `outreach` draft create/approve command | The draft must reference a **Live** hook and a non-empty set of fact IDs, all with `status = 'confirmed'`. Otherwise the command fails with `422 draft_requires_confirmed_facts` or `hook_not_live`. The drafter workflow step is skipped when the matcher returns no hook. |
| **Labelled numbers** | `outreach` validator (`lib/labelledNumbers.ts`) | Every numeric token in subject and body (`\d[\d.,]*%?`, after normalising) must equal the value of a `published_figures` entry on the draft's hook. Otherwise `422 unlabelled_number` names the offending token. This runs on agent drafts **and** on human edits. |
| **No pressure loops** | `outreach` touch + draft commands | While the prospect has a `connection_request` touch with `outcome = 'pending'`, every new draft or touch is refused (`409 connection_pending`). The one exception is logging the outcome of that request. The follow-up sweep ignores pending connection requests. |
| **Text limits** | zod validators in every module | Long text fields have explicit `max`. Values over the limit are **refused** with a field error, never truncated. Channel limits apply on top (connection note `< 300` characters). |

### End-to-end flow (one record, acceptance run)

```
Manager ─ 1. Strategy v1 → edit weights → v2 published ──► prospects re-scored (worker)
Manager ─ 2. "Find companies" on v2 ──► [agent] company_scout (live web) ──► companies created (source=agent)
               (or: add by hand / CSV import)
          3. prospects.company.added ──► [agent] company_researcher (live web)
               ├─ facts (source URL, date, confidence) ── confidence < threshold → Likely → Owner confirms
               └─ seats: #1 champion, #2–#3 backups ──► people in CRM + prospects rows (owner assigned)
          4. score (deterministic): Fit / Warmth / Timing → weighted → band → next action
          5. hook match (deterministic, business_rules expressions) → hook + reason | "No hook fits: <reason>"
          6. [agent] message_drafter → outreach draft (pending_approval), within channel limit
Owner  ── 7. edit + APPROVE (the one human gate) → copy → sends by hand on LinkedIn/email → "Log as sent"
Owner  ── 8. touch log … reply "call booked" ──► Lead (deal @ Lead) → Qualified (Deal) → Won
                                              ──► company lifecycle = customer (Account) + Project (team, milestones)
Every write ──► action_logs: actor (agent principal | user) + on_behalf_of (the human who set it in motion)
```

### Design decisions

| Decision | Why |
|----------|-----|
| Domain modules are AI-agnostic | The pipeline must work by hand (manual facts, seats, drafts). Agents are an accelerator that can be swapped or switched off. This mirrors the travel demo's split. |
| Scoring and matching are deterministic code, not agents | The score and the reason a hook fired must be explainable and repeatable (acceptance: "the score, the matched hook and its reason are visible"). Agents are used only where judgement over unstructured text is needed: finding companies, extracting facts, writing. |
| Owner = CRM person owner | "Each person has one owner" across strategies. Reusing `customer_entities.owner_user_id` keeps one owner per person everywhere in the CRM. `prospects` stores only the operator. |
| Facts are a separate table, not custom fields | Each fact needs source URL, observed date, confidence, status and who confirmed it. Custom fields hold values only. |
| Touches mirror into `customer_interactions` | Outreach shows up on the CRM person and company timeline with no extra UI. `outreach_touches` keeps the fields the CRM lacks (`outcome`, `action`, follow-up due date, draft link). |
| Project is a new module, not `staff_time_projects` | Staff time projects are time-tracking records with no milestones. Chosen by the user on 2026-11-30. A Project can optionally link a staff time project later. |

### Alternatives considered

- **Agent Orchestrator proposals as the approval gate.** Rejected (D7). `main` lacks `execute_approved_proposal`, and the human gate would be split between the Caseload and the CRM. Proposals remain available for future auto-approval policies.
- **Hooks stored as `BusinessRule` rows.** Rejected for the demo. The engine returns no per-condition trace, and rule rows would be managed in a second admin UI. The hooks store expressions in the engine's format, so migrating them to rule sets later is mechanical.
- **Prepared or scripted research data.** Rejected by the user (D2).
- **Implementing the upstream lead funnel.** Out of scope: it is a core change. D3 maps Lead onto deals and can switch to a real lead entity later.

## Architecture

### Module dependency graph

```
            bizdev_agents  (enterprise AO; glue)
          ┌──────┼───────────────┬──────────────┐
          ▼      ▼               ▼              ▼
  bizdev_playbooks ◄── prospects ◄── outreach ──► delivery_projects
          │              │             │              │
          └──────────────┴──── customers (CRM) ───────┘
                    business_rules (expressions) · audit_logs · dashboards · scheduler
```

- Arrows are **service/event dependencies through DI and events**. There are no ORM relationships between modules; records refer to each other by FK ID only.
- `prospects` resolves the `bizdevPlaybookService` (strategy version + weights) from DI.
- `outreach` resolves `bizdevHookMatcher` and `prospectService`.
- `delivery_projects` only subscribes to events (`outreach.call.booked`, `customers.deal.won`).
- `bizdev_agents` calls the domain modules only through their workflow-safe commands and read services.

### Cross-module contract summary

| Contract | Owner | Consumers |
|----------|-------|-----------|
| Event `bizdev_playbooks.strategy_version.published` | playbooks | prospects (re-score), bizdev_agents |
| Event `bizdev_playbooks.hook.updated` (incl. status change) | playbooks | outreach (mark drafts on a hook that left Live as `superseded`) |
| Event `prospects.company.added` `{companyId, strategyId, source}` | prospects | bizdev_agents (research process) |
| Event `prospects.fact.confirmed` / `prospects.fact.rejected` | prospects | prospects (re-score), bizdev_agents (re-match + draft) |
| Event `prospects.prospect.scored` `{prospectId, band, nextAction, weightedScore}` | prospects | bizdev_agents (match + draft), outreach |
| Event `prospects.prospect.owner_changed` | prospects | outreach (re-route pending drafts) |
| Event `outreach.draft.approved` / `outreach.touch.logged` | outreach | bizdev_agents (audit view), prospects (state) |
| Event `outreach.call.booked` `{prospectId, personId, companyId, ownerUserId, touchId}` | outreach | delivery_projects |
| Event `delivery_projects.project.created` | delivery_projects | dashboards |
| DI `bizdevPlaybookService`, `bizdevHookMatcher` | playbooks | prospects, outreach, bizdev_agents |
| DI `prospectService` (context for matching/drafting), `prospectScorer` | prospects | outreach, bizdev_agents |
| Workflow-safe commands (see each module) | each domain module | bizdev_agents |

## Data Models

Summarised here; the full columns are in each module spec. Every table has `id` (uuid), `tenant_id`, `organization_id`, `created_at`, `updated_at` and `deleted_at`. Every user-editable entity supports optimistic locking via `updated_at`.

| Module | Tables |
|--------|--------|
| `bizdev_playbooks` | `bizdev_strategies`, `bizdev_strategy_versions`, `bizdev_hooks` |
| `prospects` | `prospect_company_profiles` (extension of `customers` company), `prospect_company_facts`, `prospect_seats`, `prospect_team_connections`, `prospects` |
| `outreach` | `outreach_drafts`, `outreach_touches` |
| `delivery_projects` | `delivery_projects`, `delivery_project_members`, `delivery_project_milestones`, `delivery_milestone_templates` |
| `bizdev_agents` | `bizdev_pipeline_runs` (projection: last process instance and step per company/prospect, for widgets) |

## API Contracts

All modules use `makeCrudRoute` with OpenAPI, zod validators and `requireFeatures` guards. The routes beyond plain CRUD:

| Route | Module | Purpose |
|-------|--------|---------|
| `POST /api/bizdev_playbooks/strategies/:id/versions` | playbooks | Create a draft version (copy of current) |
| `POST /api/bizdev_playbooks/strategy-versions/:id/publish` | playbooks | Publish → emits event → re-score |
| `POST /api/bizdev_playbooks/hooks/match` | playbooks | Dry-run match for a prospect (`{prospectId}` → hook + reason trace) |
| `POST /api/prospects/companies` | prospects | Add a company by hand to a strategy (creates/links CRM company) |
| `POST /api/prospects/import/preview`, `/import/commit` | prospects | CSV import of companies |
| `POST /api/prospects/connections/import` | prospects | Team member's LinkedIn connections CSV |
| `POST /api/prospects/facts/:id/confirm` · `/reject` | prospects | Likely → confirmed/rejected |
| `POST /api/prospects/:id/take-over` · `/delegate` · `/warmth` | prospects | REQ-12, REQ-05 |
| `GET /api/prospects/work-list` | prospects | Ranked list for the current user (owner or operator) |
| `POST /api/outreach/drafts/:id/approve` · `/discard` | outreach | The human gate |
| `POST /api/outreach/touches` | outreach | Log as sent / log outcome |
| `POST /api/bizdev_agents/strategies/:id/scout` · `/companies/:id/research` | bizdev_agents | Start agent processes by hand |

## Demo Seed Data (`seedExamples` only)

- **Team:** three users with new roles:
  - Mia Novak, `bizdev_manager`
  - Alex Reed, `bizdev_owner`
  - Sam Ortiz, `bizdev_operator`

  Each role's features are defined in the module `setup.ts` files. Passwords come from the init output and are never committed.
- **Strategy:** "Mid-market logistics — DACH & PL", v1 published:
  - industries: logistics, freight forwarding, 3PL
  - size: 200–2,000 employees
  - geographies: DE, AT, CH, PL
  - target seats: COO, Head of Operations, CTO
  - triggers: new COO/CTO hired ≤ 120 days; fleet expansion announced ≤ 180 days; funding round ≤ 180 days
  - weights: Fit 40 / Warmth 30 / Timing 30
  - thresholds: Hot ≥ 70, Warm ≥ 45
  - confidence threshold: 0.7
- **Hooks (4):**
  - three **Live** cases, each with `published_figures` and a public case URL:
    - "Dispatch automation" (−32% dispatch planning time)
    - "Carrier onboarding portal" (onboarding from 9 days to 2)
    - "Customs document extraction" (14,000 documents per month)
  - one **Draft** hook, to show that only Live hooks are used
  - every hook has use-when and don't-use-when expressions
- **Team connections:** a sample LinkedIn-connections CSV for Alex at `apps/mercato/src/modules/prospects/examples/`. A real export from each presenter can replace it before the demo.
- **Companies:** none are pre-seeded, because research is live (D2). A sample import CSV (3 real public companies) ships in `examples/` for the "file import" path.
- **CRM pipeline:** "BizDev" with stages Lead (call booked), Qualified, Proposal; won/lost are deal statuses.
- **Milestone template:** "Pilot project": Kick-off, Discovery workshop, Pilot live, Review & scale decision.

## Demo Script → implementation mapping

| # | Presenter does | Visible proof | REQ / rule |
|---|----------------|---------------|-----------|
| 1 | Mia opens the strategy and changes the Timing weight 30 → 40 (Fit 30). | Version v2 is created; v1 is read-only. A re-score progress bar runs and bands change on the work list. | REQ-01 |
| 2 | Mia clicks **Find companies**. | The scout runs on the live web. Candidate companies appear with "why it fits" and source links, created as `source: agent`. | REQ-02 |
| 3 | Mia imports `examples/companies.csv` and adds one company by hand. | Three entry paths into the same list. | REQ-02 |
| 4 | The research runs (auto-started). | Facts show source link, date and confidence. One fact is **Likely** (amber); Alex confirms it in the work list's "To confirm" tab. | REQ-03 |
| 5 | Open the company. | Seats: #1 champion and #2–#3 backups, each with a rationale. **Promote backup** swaps the ranking. | REQ-04 |
| 6 | Alex imports his connections CSV and sets the warmth ladder to *Ally* for the champion. | Warmth sub-score and the "Alex knows them (connections import)" chip. | REQ-05 |
| 7 | Open the score card. | Fit / Warmth / Timing with the per-criterion breakdown, weighted score, band **Hot** and next action **Ask for the call**. | REQ-06 |
| 8 | Open the match panel. | The hook "Dispatch automation" matched. Reason: `industry ∈ {logistics…} ✓ · headcount 200–2000 ✓ · trigger "new COO" 41 days ago ✓ · don't-use: "already a customer of competitor X" ✗`. A second prospect shows **"No hook fits"** and has no draft. | REQ-07/08, rule "no guess" |
| 9 | Open the draft. | Connection note, 274/299 characters. Alex types "45%" → refused: *"45% is not a published figure of this hook"*. He reverts the edit. | REQ-09, rules "labelled numbers", "text limits" |
| 10 | Alex clicks **Approve**, copies the text, sends it on LinkedIn by hand, then clicks **Log as sent** (connection request). | Prospect state *Awaiting connection*: draft and follow-up actions are disabled. | REQ-10, rule "no pressure loops" |
| 11 | Alex logs *accepted*, then *reply: call booked*. | Lead created: a CRM deal at stage *Lead*, linked from the prospect. | REQ-11, REQ-13 |
| 12 | Move the deal to Qualified, then mark it won. | The company becomes a customer (Account). Project "Pilot — <company>" is created with team Alex, Sam and Mia and four milestones. | REQ-13 |
| 13 | Delegation: Alex delegates a second prospect to Sam. Sam logs a touch. | Touch shows *sender Sam, owner Alex*. | REQ-12 |
| 14 | Open **Pipeline history** on the prospect. | Every step is labelled 🤖 *Agent (company_researcher), on behalf of Mia* or 👤 *Alex*. | REQ-14 |
| 15 | Mia opens the dashboard. | Roll-up by owner, by strategy and by hook: counts per band, drafts approved, calls booked, projects. | REQ-15 |
| 16 | (Optional) Claude Desktop through MCP lists Hot prospects and logs a touch; approving is not available there. | Same role permissions apply. | REQ-16 |
| 17 | (Optional) `yarn mercato agent_orchestrator eval --agent bizdev_agents.message_drafter`. | Golden cases pass: length, labelled numbers, no-hook → no draft. | REQ-17 |

**Acceptance (source §07):** steps 1–12 + 14 run one record through all eight steps with one human approval (step 10). Score, hook and reason are visible (7–8). The Lead → Project path completes (11–12). Every step shows in the audit trail as agent or person (14).

## Implementation Plan (cross-module phasing)

| Phase | Deliverable | Depends on |
|-------|-------------|-----------|
| P1 | `bizdev_playbooks` (strategies, versions, hooks, matcher, admin UI) + `delivery_projects` (projects, members, milestones, templates, conversion subscribers) + roles and seeds | — |
| P2 | `prospects` (company add / CSV import, facts with confirm queue, seats, connections import, warmth ladder, scorer + re-score worker, ownership and delegation, work list) | P1 |
| P3 | `outreach` (drafts + four rules + approval, touches + CRM mirror, follow-up sweep, booked-call event) | P1, P2 |
| P4 | `bizdev_agents` (scout, researcher, drafter, processes/workflows, pipeline projection, widgets, Pipeline history tab) | P1–P3, AO |
| P5 | MCP tool packs, dashboard roll-up widgets, golden evals, demo runbook, full integration coverage | P1–P4 |

The domain units (P1–P3) are demo-able by hand before any agent exists.

## Testing Strategy

- **Unit:**
  - scorer, with every ladder level, connection strength, trigger age and threshold edge
  - hook matcher, including the leaf trace and no-match
  - labelled-number extraction (`32%`, `9→2`, `14,000`, `14.000`, dates excluded)
  - channel limits and the follow-up sweep date arithmetic
- **Integration (Playwright, self-contained fixtures via API, cleanup in `finally`):** each module spec lists its `TC-BIZDEV-*` cases. Agent processes run against a **stub web-research adapter** and the AO test LLM double registered in the test container. This keeps CI deterministic while the product stays live-only (D2).
- **Live smoke (manual, before each demo):** `yarn mercato bizdev_agents demo:preflight`. It checks the LLM key, the web-research adapter, one live search and one fetch, and agent principal features.

## Risks & Impact Review

| Risk | Severity | Area | Mitigation | Residual |
|------|----------|------|------------|----------|
| Live web returns different, irrelevant or no companies on stage | High | demo | Script steps 3–17 work on *any* company. The hand-added company and CSV path guarantee at least one record. `demo:preflight` runs a live query 1 h before. The scout shows "why it fits" so a weak result is still explainable. | Medium: a slow search adds wall time. |
| Research hallucinates a fact | High | trust | A source URL and date are required (zod). Confidence below threshold → Likely → human confirm. Drafts use only confirmed facts (rule "no guess"). | Low |
| Draft invents a number | High | trust | The labelled-number validator rejects agent and human text alike. An eval case covers it. | Low |
| Personal data of real people from the web (GDPR) | High | compliance | Public professional data only (D10); no `linkedin.com` fetch; encrypted person fields; delete via the CRM person delete; retention noted in the runbook. | Medium: a production deployment needs a lawful-basis review. |
| LinkedIn terms of service | Medium | compliance | No automation, no scraping, manual connections export only (D6, D9). | Low |
| API and search costs during rehearsals | Medium | cost | Scout capped at 10 companies per run; researcher capped at 6 searches and 8 fetches per company (agent budget). | Low |
| Re-score of many people on publish | Low | perf | Queue worker, batched (100 per job), progress via `ProgressJob`. | Low |
| Owner change while a draft is pending | Low | data | `owner_changed` → the pending draft is re-routed to the new owner and keeps its history. | Low |

## Final Compliance Report

- Placement in `apps/mercato/src/modules/` (D1). No core package changes; generated files are not edited by hand.
- No ORM relations across modules; cross-module links are FK IDs, events and DI services.
- Tenant and organisation scoping on every table, query and job.
- zod validators in `data/validators.ts`; `findWithDecryption` for CRM reads.
- i18n for all strings; DS tokens only; dialogs support Cmd/Ctrl+Enter and Escape.
- Optimistic locking (default on) on every editable entity.
- Commands with undo for every mutation, which gives audit coverage (REQ-14).
- RBAC by feature IDs only: roles `bizdev_manager`, `bizdev_owner`, `bizdev_operator`. The agent principal gets read features plus the workflow-safe write commands it needs, and **never** `outreach.drafts.approve` or `outreach.touches.log`.
- Integration tests ship with each phase.

## Implementation Status

| Phase | Status | Date | Notes |
|-------|--------|------|-------|
| P1 — `bizdev_playbooks` + `delivery_projects` + roles/seeds | Done | 2026-11-30 | App modules; roles via `bizdev_playbooks demo:seed` + `auth sync-role-acls` for tenants created before the modules |
| P2 — `prospects` | Done | 2026-11-30 | |
| P3 — `outreach` | Done | 2026-11-30 | |
| P4 — `bizdev_agents` | Done | 2026-11-30 | Agent-principal workaround, see the module spec |
| P5 — MCP packs, roll-ups, evals, preflight, integration coverage | Done | 2026-11-30 | 35 integration specs (28 domain + 7 agent), 320 unit tests |

Open items:
- A live demo needs a real LLM provider key and a web-research adapter key; `demo:preflight` checks both.
- Injected CRM tab labels render raw i18n keys in the dev server (for example `bizdev_agents.tab.title`).
- Agent integration specs run against a server started with `OM_INTEGRATION_TEST=true OM_BIZDEV_TEST_DOUBLES=1 OM_AI_PROVIDER=bizdev-test-double`, and the Playwright env needs `OM_ENABLE_ENTERPRISE_MODULES=true OM_ENABLE_ENTERPRISE_MODULES_AGENTS=true`.

## Changelog

- **2026-11-30:** Initial draft from the iForAI requirements PDF. Decisions D1–D10. User answers: live web research only (D2); reuse the CRM plus a new Projects module (D3).
- **2026-11-30:** Implemented; added Implementation Status and deviations.
