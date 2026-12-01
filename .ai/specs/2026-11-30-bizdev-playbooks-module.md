# `bizdev_playbooks` Module — Strategies, Hook Library, Hook Matcher

> **Status:** Draft · **Date:** 2026-11-30 · **Umbrella:** [`2026-11-30-bizdev-pipeline-demo.md`](2026-11-30-bizdev-pipeline-demo.md)
> **Placement:** `apps/mercato/src/modules/bizdev_playbooks/` · **Requirements:** REQ-01, REQ-07, REQ-08 (+ REQ-14/16 coverage)

## TLDR

- **What we target:** a **strategy** is defined once and versioned. A published version is immutable. Changing weights (or any targeting field) creates a new version, and publishing it re-scores the affected people.
- **What we say:** the **hook library** holds proven cases, each with:
  - use-when and don't-use-when rules
  - labelled **published figures**
  - a message template
  - a lifecycle of `draft` → `live` → `retired`

  Only Live hooks can be used in a message.
- **Which hook fits:** the **hook matcher** is deterministic. It evaluates each hook's rules against a prospect context with the `business_rules` expression evaluator. It returns the winning hook and a leaf-by-leaf **reason trace**. No match means no draft.
- **No AI here.** This module does not depend on Agent Orchestrator.

## Overview

The Manager owns this module: they define strategies, weights and hooks. The module is consumed by:
- `prospects`: weights, thresholds, target seats and triggers for scoring
- `outreach`: hook, figures and template for drafts and the labelled-numbers rule
- `bizdev_agents`: strategy parameters for the scout's searches

## Problem Statement

Targeting and messaging rules drift when they live in people's heads. Weights must be traceable: which version scored this person? A message must come from a proven case chosen by an explicit rule, not by a model's guess.

## Proposed Solution

### Strategy versioning

The model follows the `forms_form_version` pattern:
- `bizdev_strategies` is the stable identity: name, manager, `current_version_id`.
- `bizdev_strategy_versions` holds the content: segment, industries, size range, geographies, target seats, triggers, weights, band thresholds and confidence threshold.
- A version moves `draft` → `published` → `superseded`. **Only a draft is editable.**
- `POST /strategies/:id/versions` copies the current version into a new draft. Publishing does three things:
  - sets the previous published version to `superseded`
  - points `current_version_id` at the new version
  - emits `bizdev_playbooks.strategy_version.published` with `{strategyId, versionId, previousVersionId, changedFields[]}`
- `prospects` subscribes and re-scores (REQ-01).
- Weights must sum to 100 (zod refine), and the thresholds must satisfy `0 < warm < hot ≤ 100`.
- `content_hash` (sha256 of the canonical JSON) blocks publishing a version identical to the current one (`409 no_changes`).

### Hook library

A hook has these fields:
- `title`
- `case_summary` (≤ 2,000)
- `published_case_url` (required for `live`)
- `published_figures`: `[{key, label, value, unit}]`. Values are strings, normalised for comparison, e.g. `{key:"dispatch_time", label:"Dispatch planning time", value:"-32", unit:"%"}`.
- `message_template` (≤ 1,200; placeholders `{{person.firstName}}`, `{{company.name}}`, `{{fact.<key>}}`, `{{figure.<key>}}`)
- `channels[]`: the allowed channels
- `use_when`, `dont_use_when`: business_rules `ConditionExpression` JSON, validated with `validateConditionExpressionForApi`
- `priority`
- `strategy_id`: nullable, meaning a global hook
- `status`

Going **Live** requires a case URL, at least one figure, a non-empty `use_when`, and a template whose `{{figure.*}}` keys all exist. A Live hook's rules and figures are frozen. Editing them sets the status back to `draft`, which requires `bizdev_playbooks.hooks.publish` to re-publish. Every status change emits `bizdev_playbooks.hook.updated`.

### Hook matcher (`lib/hookMatcher.ts`, DI `bizdevHookMatcher`)

```ts
type MatchContext = {
  company: { industry: string | null; headcount: number | null; country: string | null; isCustomer: boolean }
  facts: Record<string, { value: string; observedAt: string; ageDays: number }>   // CONFIRMED facts only
  triggers: Array<{ key: string; ageDays: number }>                               // confirmed trigger facts
  person: { seat: string | null; seniority: string | null; warmthLevel: WarmthLevel | null }
  channel: Channel
}
type LeafTrace = { field: string; operator: string; expected: unknown; actual: unknown; passed: boolean }
type HookMatch = {
  hook: { id: string; title: string } | null
  reason: { useWhen: LeafTrace[]; dontUseWhen: LeafTrace[] }        // trace of the winner
  rejected: Array<{ hookId: string; title: string; failedOn: 'use_when' | 'dont_use_when' | 'channel'; trace: LeafTrace[] }>
}
```

- **Candidates:** hooks with `status = 'live'` whose strategy is the prospect's strategy or global, and whose `channels` include the requested channel. They are ordered by `priority` descending, then `updated_at`.
- **Winner:** the first candidate where `use_when` is true and `dont_use_when` is false or empty.
- **Evaluation:** the matcher walks the expression tree. It calls `evaluateExpression` from `@open-mercato/core/modules/business_rules/lib/expression-evaluator` per leaf to build the `LeafTrace`, and again on the whole tree to get the authoritative result. A test asserts both agree.
- **No winner:** `hook = null`, and the UI renders "No hook fits" with the closest rejection's failed leaves.
- The matcher is pure apart from the read. It persists nothing; `outreach` stores the trace on the draft.

### Admin UI

- **Strategies list:**
  - DataTable: name, current version, status, manager, people count (enricher from `prospects`)
- **Strategy detail:**
  - version selector
  - read-only published view
  - draft editor (CrudForm) with a weight sliders group that live-validates the sum of 100
  - **Publish** dialog showing a diff of the changed fields
  - injection spot `bizdev_playbooks.strategy.detail:actions`, used by `bizdev_agents` for the **Find companies** button
- **Hook library:**
  - DataTable with status chips (DS status tokens)
  - **Hook editor:** a CrudForm with the business_rules condition builder component (reused from the `business_rules` backend UI where exported, otherwise a JSON editor with validation), a figures repeater and a template preview
  - **Test match** panel: pick a prospect, see the trace (calls `POST /hooks/match`)

## Architecture

```
bizdev_playbooks/
  index.ts  acl.ts  setup.ts  di.ts  events.ts  ce.ts?  ai-tools.ts
  data/{entities.ts, validators.ts}
  commands/{strategies.ts, strategyVersions.ts, hooks.ts}
  api/{strategies, strategy-versions, hooks, hooks/match}/route.ts
  lib/{hookMatcher.ts, conditionTrace.ts, canonicalHash.ts, seeds.ts}
  backend/bizdev/{strategies, strategies/[id], hooks, hooks/[id]}/page.tsx
  i18n/en.json
```

- **DI:**
  - `bizdevPlaybookService`: `getCurrentVersion(strategyId)`, `getVersion(id)`, `listLiveHooks(scope)`, `getHook(id)`
  - `bizdevHookMatcher`
- **Commands (undoable, workflow-safe where marked ✱):**
  - `bizdev_playbooks.strategy.create|update|archive`
  - `bizdev_playbooks.strategy_version.create_draft|update|publish`
  - `bizdev_playbooks.hook.create|update|set_status`
- **ACL:**
  - `bizdev_playbooks.strategies.view|manage|publish`
  - `bizdev_playbooks.hooks.view|manage|publish`
  - Role grants (`setup.ts`): manager gets all; owner and operator get `*.view`; the agent principal gets `*.view`.

## Data Models

**`bizdev_strategies`:** `id`, `name` (≤ 200), `description` (≤ 2,000, null), `manager_user_id`, `status` (`active|archived`), `current_version_id` (null until the first publish), common columns.

**`bizdev_strategy_versions`:**

| Column | Type | Notes |
|--------|------|-------|
| `strategy_id` | uuid | FK id |
| `version_number` | int | unique per strategy |
| `status` | text | `draft|published|superseded` |
| `segment` | text ≤ 500 | free description |
| `industries` | text[] | normalised lower-case |
| `size_min`, `size_max` | int null | employees |
| `geographies` | text[] | ISO-3166 alpha-2 |
| `target_seats` | jsonb | `[{title, seniority?, department?, priority 1–5}]`, max 10 |
| `triggers` | jsonb | `[{key, label, maxAgeDays}]`, max 10; `key` matches a fact key (`trigger:new_coo`) |
| `weights` | jsonb | `{fit, warmth, timing}`, ints summing to 100 |
| `band_thresholds` | jsonb | `{hot, warm}` |
| `confidence_threshold` | numeric(3,2) | default 0.70 |
| `content_hash` | text | sha256 |
| `changelog` | text ≤ 1,000 | |
| `published_at`, `published_by_user_id` | | |

**`bizdev_hooks`:** `strategy_id` (null = global), `title` (≤ 200), `case_summary`, `published_case_url`, `published_figures` (jsonb, max 10), `message_template`, `channels` (text[]), `use_when` (jsonb), `dont_use_when` (jsonb null), `priority` (int), `status` (`draft|live|retired`), `went_live_at`, `went_live_by_user_id`, common columns.

## API Contracts

The standard CRUD routes via `makeCrudRoute` serve `strategies`, `strategy-versions` (list/get, plus update on drafts) and `hooks`, each with OpenAPI.

| Route | Body | Response | Errors |
|-------|------|----------|--------|
| `POST /api/bizdev_playbooks/strategies/:id/versions` | `{}` | new draft version | 409 if a draft already exists |
| `POST /api/bizdev_playbooks/strategy-versions/:id/publish` | `{changelog?}` | published version | 409 `no_changes`, 422 validation |
| `POST /api/bizdev_playbooks/hooks/:id/status` | `{status}` | hook | 422 `hook_not_publishable` with the missing items |
| `POST /api/bizdev_playbooks/hooks/match` | `{prospectId, channel}` | `HookMatch` | 404 |

## Integration Tests

- **TC-BIZDEV-PB-001:** create a strategy, publish v1, edit the weights in a new draft, publish v2. Then v1 is `superseded`, the event is emitted, and a weight sum ≠ 100 is refused.
- **TC-BIZDEV-PB-002:** a hook can't go Live without a case URL or figures; editing a Live hook's rules sets it back to draft.
- **TC-BIZDEV-PB-003:** the match API returns the Live hook with a trace; a draft hook is never returned; a don't-use-when hit rejects; no candidates gives `hook: null`.
- **TC-BIZDEV-PB-004 (UI):** the publish dialog shows the diff, and the version selector shows read-only v1.

## Risks & Impact Review

| Risk | Severity | Mitigation | Residual |
|------|----------|------------|----------|
| Leaf trace disagrees with the engine result | Medium | The authoritative result comes from the whole-tree evaluation; a unit test checks they agree over a fixture matrix. | Low |
| A hook leaves Live while drafts reference it | Medium | `hook.updated` → `outreach` marks pending drafts `superseded`; approving checks Live again. | Low |
| Condition builder UI not exported from `business_rules` | Low | Fall back to a JSON editor plus server validation. | Low |

## Final Compliance Report

The module meets the umbrella checklist with no exceptions:
- no cross-module ORM relations
- zod validation with max lengths
- undoable commands
- optimistic locking on strategies, versions and hooks
- i18n and DS tokens

## Implementation Status

| Phase | Status | Date | Notes |
|-------|--------|------|-------|
| P1 — strategies, versions, hooks, matcher, admin UI, roles, seeds | Done | 2026-11-30 | TC-BIZDEV-PB-* passing |

Deviations:
- Hook rule keys such as `trigger:new_coo` are rewritten to `trigger_new_coo`, because the `business_rules` evaluator does not allow `:` in field paths.
- The matcher also returns `closestRejection` for the "No hook fits" reason.
- Added CLI `demo:seed --tenant --org`: it ensures the BizDev roles and seeds the demo strategy and hooks.
- BizDev roles also get the CRM view/manage features they need (`BIZDEV_CRM_FEATURES`).

## Changelog

- **2026-11-30:** Initial draft.
- **2026-11-30:** Implemented; added Implementation Status and deviations.
