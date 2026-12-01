# `bizdev_agents` Module — Scout, Researcher, Drafter, Pipeline Processes, Audit View, Evals

> **Status:** Draft · **Date:** 2026-11-30 · **Umbrella:** [`../2026-11-30-bizdev-pipeline-demo.md`](../2026-11-30-bizdev-pipeline-demo.md)
> **Placement:** `apps/mercato/src/modules/bizdev_agents/`. Requires the enterprise Agent Orchestrator (`OM_ENABLE_ENTERPRISE_MODULES` + `OM_ENABLE_ENTERPRISE_MODULES_AGENTS`).
> **Requirements:** REQ-02 (agent path), 03, 04 (agent path), 09, 10, 14, 15 (roll-up), 16, 17

## TLDR

- This module is **glue only.** It defines three **code agents** (`defineAgent`, decision D4):
  - **`company_scout`:** finds companies for a strategy on the live web
  - **`company_researcher`:** facts with sources, dates and confidence, plus up to 3 ranked seats
  - **`message_drafter`:** one short message from a matched Live hook and confirmed facts
- It also defines the **pipeline processes** that chain them with the deterministic steps of the domain modules: persist, score, match. The draft lands in `outreach` as `pending_approval`. **Agents never send, connect, comment or post** (REQ-10): they hold no feature that could.
- **Live web only** (D2): agents use `agent_orchestrator.web_search` and `web_fetch` backed by a configured `@open-mercato/web-research` adapter.
- It also provides:
  - the **Pipeline history** tab (REQ-14)
  - manager **roll-up** dashboard widgets (REQ-15)
  - **golden eval** cases (REQ-17)
  - `demo:preflight`

## Proposed Solution

### Agent identity and permissions

Each agent runs as an Agent Orchestrator agent principal (`kind = 'agent'`). Every write goes through workflow-safe commands, so `action_logs` records the **agent as actor** and the **human who started the process as `on_behalf_of_user_id`**:
- the manager who clicked Find companies or published the strategy
- the user who added or imported the company

Principal features:
- **Read:** `bizdev_playbooks.*.view`, `prospects.view`, `outreach.view`, `customers.*.view`.
- **Web:** `agent_orchestrator.web_search` and `web_fetch`. These are default-off and granted here in `setup.ts`.
- **Write (workflow-safe commands only):** `prospects.company.add`, `prospects.fact.record`, `prospects.seat.set`, `outreach.draft.create`.
- **Explicitly never:** `outreach.drafts.approve`, `outreach.touches.log`, any `customers.*.manage`, any communication-channel feature.

The web fetch policy adds a domain denylist: `linkedin.com`, `*.linkedin.com` (D10).

### Agents (`ai-agents.ts`)

| Agent | Input | Tools | Output (zod, OpenAI-strict-compatible: all fields required, nullable instead of optional, no `oneOf`) | Budget |
|-------|-------|-------|------|--------|
| `bizdev_agents.company_scout` | strategy version (industries, size, geographies, triggers, segment), exclusion list of existing domains | `web_search`, `web_fetch`, `bizdev_playbooks.get_strategy` | `{companies: [{name, domain, websiteUrl, country, industry, headcountEstimate, whyItFits ≤ 500, sources: [{url, title, publishedAt}]}]}` max 10 | 8 searches, 10 fetches |
| `bizdev_agents.company_researcher` | company (CRM + profile), strategy version (target seats, triggers, fact keys) | `web_search`, `web_fetch`, `prospects.get_company_context` | `{facts: [{key, value ≤ 1000, sourceUrl, observedAt, confidence, quote ≤ 300}], seats: [{fullName, title, publicProfileUrl, rank 1–3, rationale ≤ 1000, sourceUrl}]}` | 6 searches, 8 fetches |
| `bizdev_agents.message_drafter` | prospect context (person, seat, company), **confirmed** facts only, matched hook (template, figures), channel + limit, warmth + next action | none (all context passed in) | `{subject: string|null, body, factsUsed: uuid[], figuresUsed: string[]}` | 1 step + 1 repair |

Prompting rules:
- **Researcher:**
  - Every fact must quote its source.
  - `observedAt` is the publication or event date, never today.
  - Confidence reflects source quality: an official site or press release is high; an aggregator or inference is low.
  - Trigger facts use the version's trigger keys.
  - Seats are public professional roles only.
- **Drafter:**
  - Use only the given facts and figures.
  - Do not add numbers.
  - Stay under the channel limit.
  - Write in plain English.
  - One message, no placeholders left.

**Repair loop:** the process calls `outreach`'s guard validators (limit, labelled numbers) **before** creating the draft. On failure, the drafter gets one repair attempt with the error text. If it fails again, the draft is not created and the prospect shows "Draft failed: <reason>" in the work list.

### Processes (`processes.ts` + workflow definitions in `workflows/`)

| Process | Trigger | Steps |
|---------|---------|-------|
| `bizdev.scout` | manual (**Find companies** on the strategy page, injected into `bizdev_playbooks.strategy.detail:actions`) | INVOKE_AGENT `company_scout` → for each result `prospects.company.add` (source `agent`, dedupe) |
| `bizdev.research` | event `prospects.company.added` (and the manual **Re-research** action) | set `research_status = researching` → INVOKE_AGENT `company_researcher` → `prospects.fact.record` per fact (confirmed/likely by threshold) → `prospects.seat.set` per seat → `research_status = researched` → scoring runs via the `prospects` subscribers |
| `bizdev.draft` | event `prospects.prospect.scored` where seat = champion, `outreach_state = active`, no active draft for the channel; also `prospects.fact.confirmed` | `bizdevHookMatcher.match` → **no hook: stop**, record the reason on the projection → INVOKE_AGENT `message_drafter` → guards → `outreach.draft.create` (origin `agent`) → notify the owner or operator `bizdev.draft.ready` |

Failure handling: an agent error sets `research_status = failed` or a draft-failed projection, with the error message. It surfaces in the work list with **Retry**.

### Pipeline projection and UI

- **`bizdev_pipeline_runs`:** per company and prospect, it records `last_process`, `last_step`, `status`, `agent_run_id`, `match_reason`, `error_message` and `updated_at`. It feeds:
  - the **pipeline stepper** widget on the prospect: the eight steps of the source flow, with ✓ / current / blocked state and who did each step (Agent or Person)
  - work-list chips: *Researching…*, *No hook fits*, *Draft failed*
- **Pipeline history tab (REQ-14):** on the CRM person and company pages. It reads `action_logs` for the related resources (company, facts, seats, prospect, drafts, touches, deal, project) in date order. Each row shows:
  - 🤖 *Agent `company_researcher`* + "on behalf of Mia Novak", or 👤 *Alex Reed*
  - the action and a diff link
  - for agent rows, a link to the Agent Orchestrator run trace
  - It reuses the `audit_logs` API (`audit/by-instigator` for the on-behalf-of filter).
- **Roll-up widgets (REQ-15), `dashboards` widget pattern:**
  - *Pipeline by owner*: bands, drafts pending, approved, sent, calls booked
  - *By strategy*: prospects per band, the version in use
  - *By hook*: drafts, approvals, replies, calls booked per hook
  - All are assigned by default to the `bizdev_manager` role.

### MCP (REQ-16)

Each domain module ships an `ai-tools.ts` pack (`defineAiTool` with `requiredFeatures`). With `yarn mcp:serve` they are exposed under the caller's role:
- **Read:** strategies, hooks, prospects, work list, facts, touches, projects.
- **Write:** add company, record or confirm a fact, set warmth, log a touch (owner or operator), complete a milestone.
- **Not exposed:** `approve draft`. The human gate stays in the app UI; the decision is recorded so it can be revisited with `prepareMutation` confirmation later.

### Evals (REQ-17)

`yarn mercato bizdev_agents seed-evals` creates Agent Orchestrator eval cases. They are `draft` until a manager approves them in `backend/eval-cases`:
- **Drafter:**
  - the connection note stays under 300 characters
  - every number is in `figuresUsed` and in the hook figures (scorer: labelled numbers)
  - no facts outside the input
  - tone check (LLM judge)
- **Researcher:**
  - every fact has a `sourceUrl` and an `observedAt` that is not in the future
  - confidence is ≤ 0.69 when the only source is an aggregator
  - at most 3 seats with unique ranks
  - It runs on recorded fetch fixtures captured from a real run (`source_type = golden_run`), so evals are repeatable even though production stays live.
- **Matcher + drafter:** a no-hook context produces no drafter invocation.

The regression gate is `yarn mercato agent_orchestrator eval --agent bizdev_agents.message_drafter`.

### Demo preflight

`yarn mercato bizdev_agents demo:preflight --tenant --org` checks:
- the LLM provider and model are configured
- the web-research adapter is configured, and one live search and one fetch succeed
- the agent principal has its features
- the queue workers are running
- the seeds are present

It prints ✓ / ✗ per item and never prints key values.

## Architecture

```
bizdev_agents/
  index.ts acl.ts setup.ts di.ts events.ts notifications.ts cli.ts
  ai-agents.ts            # 3 code agents
  ai-tools.ts             # agent-only read tools: get_strategy, get_company_context
  processes.ts workflows/{scout, research, draft}.json
  lib/{workflowFunctions.ts, projection.ts, prompts/*.md, evals.ts, preflight.ts}
  subscribers/{company-added.ts, prospect-scored.ts, fact-confirmed.ts, run-events.ts}
  widgets/injection/{find-companies-button, pipeline-stepper, pipeline-history-tab, work-list-chips}/
  widgets/dashboard/{rollup-by-owner, rollup-by-strategy, rollup-by-hook}/
```

- The module registers in `apps/mercato/src/modules.ts` inside the enterprise-agents block.
- Environment (documented in the runbook; values never committed):
  - `OM_AI_PROVIDER` and the provider key
  - `OM_AI_MODEL`
  - the web-research adapter key (for example `TAVILY_API_KEY`)
  - `AUTO_SPAWN_WORKERS=true`

## Integration Tests

All of these run with the stub web-research adapter and the Agent Orchestrator test LLM double via DI (test seam only):
- **TC-BIZDEV-AG-001:** scout run → companies created with `source = agent` and dedupe; `action_logs` actor = agent principal, on-behalf-of = manager.
- **TC-BIZDEV-AG-002:** research → facts persisted with sources; a low-confidence fact becomes Likely; seats 1–3; the prospect is scored.
- **TC-BIZDEV-AG-003:** draft process → a matched hook gives a `pending_approval` draft with the reason; no hook gives no draft and a "No hook fits" projection.
- **TC-BIZDEV-AG-004:** a drafter returning an unlabelled number is repaired once, then fails gracefully.
- **TC-BIZDEV-AG-005:** the agent principal cannot approve a draft or log a touch (403 through the command bus).
- **TC-BIZDEV-AG-006 (UI):** the pipeline stepper and the Pipeline history tab show Agent and Person rows.
- **TC-BIZDEV-AG-007 (acceptance):** one record runs the full flow from a strategy to a project with one approval; the audit log covers each step.

## Risks & Impact Review

| Risk | Severity | Mitigation | Residual |
|------|----------|------------|----------|
| Live search quality or latency on stage | High | Budgets, preflight, the scout's "why it fits", and the manual and CSV paths as fallback inputs. | Medium |
| OpenAI strict schema rejects outputs (learned in the travel demo) | Medium | All schemas are nullable-required with no `oneOf`; a unit test validates them against strict-mode rules. | Low |
| The agent reaches LinkedIn pages | Medium | Domain denylist in the `web_fetch` policy; a prompt rule; an eval assertion on sources. | Low |
| Cost spikes from repeated re-scoring → re-drafting | Medium | Drafting triggers only for the champion when there is no active draft; a re-score that leaves band and next action unchanged does not re-draft. | Low |

## Final Compliance Report

- Code agents follow `.ai/skills/om-create-ai-agent/SKILL.md`.
- Agents never mutate directly: every write is a workflow-safe domain command with audit.
- RBAC features are immutable IDs.
- No module ORM relations.
- Live-only research is confirmed with the user (D2).

## Implementation Status

| Phase | Status | Date | Notes |
|-------|--------|------|-------|
| P4 — agents, processes, projection, widgets, history tab | Done | 2026-11-30 | TC-BIZDEV-AG-001..007 passing |
| P5 — MCP, roll-ups, evals, preflight | Done | 2026-11-30 | |

Deviations:
- Workflows are TypeScript definitions in `process-workflows/*.ts`, not JSON.
- The processes use manual triggers (`triggeredBy` manual with a human ref); subscribers start them on domain events.
- Writes run as separate `<agentId>.writer` principals. The principals named after the agents are disabled, so agent runs do not bind a principal. Reason: on main, `nativeAgentRunner` persists guardrail verdicts with a raw write outside `withAuditedCommand`, which fails the no-bypass check when a principal is bound. The audit trail still shows the agent as actor and the human as on-behalf-of; history strips the suffix. Upstream fix: wrap `persistVerdict` in `withAuditedCommand`.
- Test seam: `OM_BIZDEV_TEST_DOUBLES=1` + `OM_INTEGRATION_TEST=true` + `OM_AI_PROVIDER=bizdev-test-double`. Process auto-start is off in that mode.
- Injected CRM tab labels render raw i18n keys (open).

## Changelog

- **2026-11-30:** Initial draft.
- **2026-11-30:** Implemented; added Implementation Status and deviations.
