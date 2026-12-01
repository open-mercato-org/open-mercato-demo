# `prospects` Module — Companies In, Facts, Seats, Warmth, Scoring, Ownership, Work List

> **Status:** Draft · **Date:** 2026-11-30 · **Umbrella:** [`2026-11-30-bizdev-pipeline-demo.md`](2026-11-30-bizdev-pipeline-demo.md)
> **Placement:** `apps/mercato/src/modules/prospects/` · **Requirements:** REQ-02, 03, 04, 05, 06, 12, 15 (+ 14/16)

## TLDR

- Prospect data is layered **on top of the CRM**: a company is a `customers` company and a person is a `customers` person. This module adds:
  - a **prospect profile** per company and strategy
  - **facts** with source, date and confidence; low confidence → **Likely** → human confirm
  - up to **3 ranked seats** per company (champion + backups)
  - **team connections** and the **warmth ladder**
  - one **prospect** row per person and strategy, carrying the deterministic **Fit / Warmth / Timing** scores, weighted score, band and next action
- **Ownership:** the single owner is the CRM person owner. A colleague with a warmer relationship can **take over**, and the owner can **delegate** outreach to an operator.
- **Work list:** each owner and operator gets one **ranked list**.
- Companies come in three ways: by hand, by CSV import, or from the `bizdev_agents` scout through the same workflow-safe command.
- **No AI here.** Facts and seats can be entered by hand.

## Problem Statement

The pipeline needs auditable facts (each with a source and date) rather than free notes. It needs a repeatable, explainable score, a single accountable owner per person, and one list that tells each owner what to do next.

## Proposed Solution

### Companies in (REQ-02)

- **By hand:** `POST /api/prospects/companies` `{strategyId, company: {name, domain?, websiteUrl?, industry?, country?, headcount?} | {customerCompanyId}}`.
  - It finds or creates the CRM company through the customers command `customers.companies.create`, deduplicating by normalised domain, then by exact name.
  - It upserts `prospect_company_profiles` with `source = 'manual'`.
  - It emits `prospects.company.added`.
- **CSV import:** `POST /import/preview` parses up to 500 rows with these columns: `name, domain, website, industry, country, headcount, notes`. It returns per-row status (`new | existing | invalid` with field errors). `POST /import/commit` `{previewId}` runs the same command per row in a queue job with a `ProgressJob`.
  - Over-long values are refused per row and never cut (rule "text limits").
  - A `sync_excel` company adapter upstream is noted as a follow-up, not a dependency.
- **Agent:** `bizdev_agents` calls the workflow-safe command `prospects.company.add` with `source = 'agent'`, `agentRunId` and `discoveryReason` (≤ 500).

### Facts (REQ-03)

`prospect_company_facts` has these fields:
- `customer_company_id`, `strategy_id` (null = strategy-independent)
- `key`: a dotted slug such as `headcount`, `industry`, `hq_country`, `tech.erp`, or `trigger:new_coo`
- `value` (≤ 1,000)
- `source_url` (required, http/https)
- `observed_at` (required date): when the fact was true or published
- `confidence` (0–1)
- `status` (`confirmed|likely|rejected`)
- `origin` (`agent|human`), `agent_run_id`
- `confirmed_by_user_id`, `confirmed_at`, `rejected_reason`

Rules:
- **Status on write:** agent facts are `confirmed` when `confidence ≥ version.confidence_threshold`, else `likely`. Human-entered facts are `confirmed`, and the person who entered them is recorded.
- **Updates:** a new value for the same key on the same company supersedes the previous fact: the old fact is soft-deleted and its history stays in the audit log.
- **Likely facts** appear in the owner's work list (**To confirm** tab) and on the company page with an amber status chip.
  - **Confirm** or **Reject** (optionally editing the value or the source) emits `prospects.fact.confirmed` or `.rejected`.
- Well-known keys feed the CRM company. `industry`, `headcount` and `hq_country` are mirrored into the CRM company fields **only if those are empty**, via the customers update command.

### Seats (REQ-04)

`prospect_seats` has these fields:
- `customer_company_id`, `strategy_id`, `customer_person_id`
- `rank` (1–3, unique per company and strategy among non-deleted rows)
- `role` (`champion` for rank 1, `backup` otherwise)
- `seat_title` (≤ 200), `rationale` (≤ 1,000)
- `origin`, `agent_run_id`

Commands:
- **`prospects.seat.set`** (workflow-safe) creates the CRM person if needed. It deduplicates by public profile URL, then by name within the company, and creates the person↔company link through customers commands. It then upserts the seat and ensures a `prospects` row exists.
- **`prospects.seat.promote`** swaps a backup with the champion. Only the champion gets a draft by default; backups stay in Nurture until promoted.

### Team connections and warmth (REQ-05)

- `prospect_team_connections` has these fields:
  - `user_id`: the team member
  - `customer_person_id` (null until matched)
  - `full_name`, `company_name`, `position`, `profile_url`
  - `strength` (`knows_well|knows|met`)
  - `source` (`linkedin_export|manual`)
  - `connected_on`
- **Import:** `POST /connections/import` takes the user's **own** LinkedIn connections export (CSV columns `First Name, Last Name, URL, Email Address, Company, Position, Connected On`). It stores rows for the **calling user only** with default strength `knows`, and lets the user edit the strength later. Email is **not stored**.
- **Matching:** a person is matched by profile URL, then by normalised full name + company. Matching runs on import and whenever a person is created by a seat.
- **Ladder:** `prospects.warmth_level` is the owner's decision on the ladder (`advocate|ally|acquaintance|connected|cold`) through `POST /:id/warmth`.
- **Derived warmth:** until the owner decides, warmth is derived from the strongest connection of the **owner** (`knows_well → ally`, `knows → acquaintance`, `met → connected`, none → `cold`). The UI marks it "derived".

### Scoring (REQ-06), DI `prospectScorer`

The scorer is pure: `score(input) → {fit, warmth, timing, weighted, band, nextAction, breakdown}`. All sub-scores are 0–100, and every criterion goes into `breakdown` for display.

**Fit** sums these criteria, each taken from **confirmed** facts or CRM fields:

| Criterion | Points |
|-----------|--------|
| Industry ∈ `version.industries` | 30 |
| Headcount within `[size_min, size_max]` | 30 (15 if within 20% outside) |
| `hq_country` ∈ geographies | 20 |
| Seat title matches a target seat | 20 × (6 − priority)/5 |

Missing data scores 0 for that criterion, marked "unknown".

**Warmth:**
- Ladder points: advocate 100, ally 80, acquaintance 55, connected 35, cold 10.
- Plus the best connection held by **any** team member: `knows_well +15`, `knows +10`, `met +5`.
- The total is capped at 100.

**Timing:** for each confirmed trigger fact listed in `version.triggers`, `100 × max(0, 1 − ageDays / maxAgeDays)`. Timing is the maximum over those triggers, or 0 when there are none.

**Weighted score and band:**
- `round((fit·w.fit + warmth·w.warmth + timing·w.timing) / 100)`
- band `hot ≥ hot threshold`, `warm ≥ warm threshold`, otherwise `nurture`

**Next action**, first rule that applies:

| Condition | Next action |
|-----------|-------------|
| Ladder `advocate` or `ally` | `ask_for_call` |
| Owner `cold`, but another team member has a connection | `ask_for_intro`, naming that colleague |
| Ladder `acquaintance` or `connected` | `dm` |
| Otherwise | `connect` |

A prospect in `on_hold` or `awaiting_connection` gets `none` (state comes from `outreach`).

Re-score triggers:
- `strategy_version.published`: a queue job re-scores every prospect of the strategy in batches of 100 with a `ProgressJob`, and stamps `strategy_version_id`.
- `fact.confirmed` and `fact.rejected`
- a ladder change, a connection import or match, a seat change
- `prospects.rescore` CLI

Each run persists the result and emits `prospects.prospect.scored`.

### Ownership and delegation (REQ-12)

- **Owner:** the owner is `customer_entities.owner_user_id` of the person. It is set on prospect creation (strategy manager by default, or the importing user for CSV) through the customers update command. Changes elsewhere in the CRM are picked up through `customers.person.updated`.
- **Take over:** `POST /:id/take-over` is allowed when the caller's connection strength to the person is stronger than the current owner's. A manager can always take over (`prospects.ownership.reassign`). The reason (≤ 500) is required and audited. It emits `prospects.prospect.owner_changed`.
- **Delegate:** `POST /:id/delegate` `{operatorUserId | null}` can be called by the owner or a manager. The operator must hold the `bizdev_operator` role features. Operators act on drafts and touches for that prospect; touches record `sender = operator`, `owner = owner`.

### Work list (REQ-15)

- **Page:** `/backend/prospects/work-list`, DataTable, default sort by weighted score descending. It shows prospects where `owner = me OR operator = me`.
- **Columns:**
  - person and seat
  - company
  - strategy
  - band chip
  - score
  - next action
  - outreach state (via a response enricher from `outreach`)
  - draft status, with an **Open draft** row action (injected column from `outreach`)
  - follow-up due date
- **Filters:** band, strategy, state.
- **Tabs:** *Next actions* (default), *To confirm* (Likely facts on my companies), *On hold*.
- **Person page:** prospect card injected into the CRM person detail (spot `crm.person.detail:sidebar`), showing the score card, seats and facts.
- **Company page:** a facts tab injected into the CRM company detail.

## Architecture

```
prospects/
  index.ts acl.ts setup.ts di.ts events.ts ai-tools.ts cli.ts
  data/{entities.ts, validators.ts, extensions.ts}   # link: customers company ↔ prospect_company_profiles
  commands/{companies.ts, facts.ts, seats.ts, connections.ts, prospects.ts}
  api/{companies, import/preview, import/commit, connections/import, facts, facts/[id]/confirm, facts/[id]/reject,
       prospects, prospects/[id]/take-over, prospects/[id]/delegate, prospects/[id]/warmth, work-list}/route.ts
  lib/{scorer.ts, csv.ts, connectionMatcher.ts, context.ts}
  subscribers/{strategy-version-published.ts, fact-changed.ts, person-updated.ts}
  workers/rescore.ts
  widgets/injection/{person-prospect-card, company-facts-tab}/
  backend/prospects/{work-list, companies/[id]}/page.tsx
  examples/{companies.csv, linkedin-connections.sample.csv}
```

- `lib/context.ts` exposes `prospectService.getMatchContext(prospectId)`, the `MatchContext` consumed by `bizdevHookMatcher`. It contains confirmed facts only.
- **ACL:**
  - `prospects.view`, `prospects.companies.manage`, `prospects.import`
  - `prospects.facts.manage`, `prospects.facts.confirm`
  - `prospects.seats.manage`, `prospects.connections.import`
  - `prospects.warmth.set`, `prospects.ownership.take_over`, `prospects.ownership.reassign`, `prospects.ownership.delegate`
- **Grants:**
  - manager: all
  - owner: all except `reassign`
  - operator: `view`, `facts.confirm`, `connections.import`
  - agent principal: `view`, plus the workflow-safe commands `company.add`, `fact.record` and `seat.set`

## Data Models

| Table | Key columns (beyond common) |
|-------|-----------------------------|
| `prospect_company_profiles` | `customer_company_id`, `strategy_id`, `source` (`manual|import|agent`), `discovery_reason`, `agent_run_id`, `research_status` (`pending|researching|researched|failed`), `last_researched_at`; unique (company, strategy) |
| `prospect_company_facts` | as described above; index (company, key, status) |
| `prospect_seats` | as described above |
| `prospect_team_connections` | as described above; unique (user, profile_url) |
| `prospects` | `customer_person_id`, `customer_company_id`, `strategy_id`, `strategy_version_id`, `operator_user_id`, `warmth_level` (null = derived), `fit_score`, `warmth_score`, `timing_score`, `weighted_score`, `band`, `next_action`, `score_breakdown` (jsonb), `outreach_state` (`active|awaiting_connection|follow_up_due|on_hold|converted`; written only via the `outreach` command `prospects.prospect.set_outreach_state`), `scored_at`; unique (person, strategy) |

Encryption: `full_name`, `profile_url` and `position` on connections are added to the module's encryption map. CRM person fields are already covered by `customers`.

## API Contracts

The CRUD routes are listed in the umbrella spec. Key responses:
- `GET /work-list?tab=next|confirm|on_hold&page&pageSize≤100` returns rows with `score`, `band`, `nextAction`, `breakdown` and `updatedAt`.
- The import preview returns `{previewId, rows:[{line, status, errors?, match?}]}`. The preview is held for 30 minutes in the tenant cache.
- `take-over` errors: `403 not_warmer` and `409 version_conflict`.

## Integration Tests

- **TC-BIZDEV-PR-001:** adding a company by hand deduplicates by domain; the profile is created; the event is emitted.
- **TC-BIZDEV-PR-002:** the CSV preview flags a missing name and a 2,001-character note; the commit imports the valid rows.
- **TC-BIZDEV-PR-003:** an agent fact below threshold becomes `likely` and appears in *To confirm*; confirming re-scores the prospect.
- **TC-BIZDEV-PR-004:** seats are ranked 1–3; promoting a backup swaps the champion; a 4th seat is refused.
- **TC-BIZDEV-PR-005:** a connections import matches a person; the derived warmth is `acquaintance`; the ladder override wins.
- **TC-BIZDEV-PR-006:** the scorer table covers each band and next action, including `ask_for_intro` via a colleague.
- **TC-BIZDEV-PR-007:** take-over is refused when the caller is not warmer; the manager can reassign; delegate to an operator.
- **TC-BIZDEV-PR-008:** publishing a new strategy version re-scores the prospects and stamps the new `strategy_version_id`.
- **TC-BIZDEV-PR-009 (UI):** the work list ranks by score and shows the *To confirm* tab.

## Risks & Impact Review

| Risk | Severity | Mitigation | Residual |
|------|----------|------------|----------|
| Duplicate CRM people from the web | Medium | Dedupe by profile URL, then by name within the company; a merge is possible via the CRM. | Low |
| Connections CSV includes third-party emails | Medium | The email column is ignored, never stored; only the caller's own rows are kept. | Low |
| Owner field changed in the CRM bypasses the take-over rule | Low | The CRM is the source of truth; the audit log shows the change; the work list follows the CRM. | Low |

## Final Compliance Report

The module meets the umbrella checklist:
- the extension entity is linked via `data/extensions.ts`, with no ORM relation to `customers`
- reads use `findWithDecryption`
- writes go through customers commands for CRM data

## Implementation Status

| Phase | Status | Date | Notes |
|-------|--------|------|-------|
| P2 — companies, facts, seats, connections, warmth, scoring, ownership, work list | Done | 2026-11-30 | TC-BIZDEV-PR-* passing |

Deviations:
- `prospects` stores an `owner_user_id` snapshot.
- Re-scoring runs inline after fact or warmth commands, plus the worker and CLI `prospects rescore`.
- Extra routes for the work list and the confirm queue.
- Added the undoable command `prospects.person.detach`. Subscribers on `customers.person.deleted` and `customers.company.deleted` clean up; the work list skips prospects whose CRM person no longer exists.
- `decideTakeOver` accepts an optional `targetUserId`.

## Changelog

- **2026-11-30:** Initial draft.
- **2026-11-30:** Implemented; added Implementation Status and deviations.
