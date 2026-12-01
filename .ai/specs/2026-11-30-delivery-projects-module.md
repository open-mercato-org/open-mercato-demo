# `delivery_projects` Module — Booked Call → Lead → Deal → Account → Project

> **Status:** Draft · **Date:** 2026-11-30 · **Umbrella:** [`2026-11-30-bizdev-pipeline-demo.md`](2026-11-30-bizdev-pipeline-demo.md)
> **Placement:** `apps/mercato/src/modules/delivery_projects/` · **Requirements:** REQ-13 (+ 14/15/16)

## TLDR

- This module turns a booked call into commercial records on the **existing CRM** (decision D3):
  - a **Lead** is a `customer_deals` row at stage *Lead (call booked)* in the seeded *BizDev* pipeline
  - "a won Lead becomes a Deal" is the move from *Lead* to *Qualified*
  - **Account** is the company with `lifecycle_stage = 'customer'`
- It adds one new record, the **Project**, with a **team** (members with roles) and **milestones** created from a template.
- **Lead:** `outreach.call.booked` creates the Lead.
- **Account and Project:** `customers.deal.won` makes the company an Account and creates the Project.
- **No AI here.**

## Proposed Solution

### Conversion subscribers (workflow-safe, idempotent)

**`outreach.call.booked` → create the Lead**
- Command `delivery_projects.lead.create_from_call`.
- **Idempotency:** if an open deal already exists for the same person and pipeline, it links that deal instead of creating a new one.
- Otherwise it creates the deal with the customers deal command:
  - title "Lead — {company} / {person}"
  - pipeline *BizDev*, stage *Lead (call booked)*
  - owner = the prospect owner
  - linked to the person and company
  - `source = 'bizdev_outreach'`
- It stores `delivery_lead_links` `{deal_id, prospect_id, touch_id}` so the prospect can show "Lead →".
- It sets the CRM company `lifecycle_stage` to `opportunity` unless it is already `customer`.

**`customers.deal.won` → Account + Project, only for deals in the *BizDev* pipeline**
1. Set the company `lifecycle_stage = 'customer'` with the customers command (Account).
2. Create the Project with command `delivery_projects.project.create_from_deal`:
   - name "Pilot — {company}"
   - `deal_id`, `customer_company_id`, `customer_person_id`
   - owner = the deal owner
   - status `planned`
   - start date = the won date
3. Team: the deal owner as `lead`, the prospect operator (if any) as `member`, and the strategy manager as `sponsor`.
4. Milestones: from the default template ("Pilot project": Kick-off +7 days, Discovery workshop +21, Pilot live +60, Review & scale decision +90), each with `due_date = start + offset`.
5. Emit `delivery_projects.project.created`.

The step is idempotent per `deal_id`, enforced with a unique index on `delivery_projects.deal_id`.

### Project management (manual)

- **Projects:** list and detail. The detail page has:
  - header with the status (`planned|active|on_hold|done|cancelled`)
  - team editor, where each user has a role (`lead|member|sponsor`)
  - milestone checklist with due dates, `status` (`open|done|skipped`), `completed_at` and `completed_by`
  - links to the deal, company and person
- Completing all milestones suggests the status `done`; the suggestion is not automatic.
- **Templates:** admin CRUD for milestone templates (`name`, `items: [{title, offsetDays, sequence}]`, max 20).
- **CRM injection:**
  - the deal detail shows a "Project" card with progress and a link
  - the company detail gets a "Projects" tab

## Architecture

```
delivery_projects/
  index.ts acl.ts setup.ts di.ts events.ts ai-tools.ts
  data/{entities.ts, validators.ts}
  commands/{leads.ts, projects.ts, milestones.ts, templates.ts}
  subscribers/{call-booked.ts, deal-won.ts}
  api/{projects, projects/[id]/members, projects/[id]/milestones, milestone-templates}/route.ts
  widgets/injection/{deal-project-card, company-projects-tab}/
  backend/delivery-projects/{page.tsx, [id]/page.tsx, templates/page.tsx}
  lib/seeds.ts        # BizDev pipeline + stages (via customers commands) + default template
```

- **ACL:**
  - `delivery_projects.view`, `delivery_projects.manage`, `delivery_projects.templates.manage`
  - Grants: manager all; owner and operator `view` + `manage`; agent principal `view`.

## Data Models

| Table | Columns (beyond common) |
|-------|-------------------------|
| `delivery_lead_links` | `deal_id`, `prospect_id`, `touch_id`; unique (deal_id) |
| `delivery_projects` | `name` ≤ 200, `deal_id` (unique), `customer_company_id`, `customer_person_id`, `owner_user_id`, `status`, `start_date`, `end_date` (null), `description` ≤ 2,000 |
| `delivery_project_members` | `project_id`, `user_id`, `role`; unique (project, user) |
| `delivery_project_milestones` | `project_id`, `title` ≤ 200, `sequence`, `due_date`, `status`, `completed_at`, `completed_by_user_id` |
| `delivery_milestone_templates` | `name` ≤ 200, `is_default`, `items` (jsonb) |

## API Contracts

CRUD via `makeCrudRoute` for projects, members, milestones and templates, with OpenAPI and optimistic locking.

`POST /projects/:id/milestones/:mid/complete` marks a milestone done; `/reopen` reopens it.

## Integration Tests

- **TC-BIZDEV-DP-001:** `outreach.call.booked` creates a deal at stage *Lead* in *BizDev* with owner and links; a repeated event does not duplicate it.
- **TC-BIZDEV-DP-002:** marking the deal won makes the company `lifecycle_stage = customer`, creates a Project with 3 members and 4 milestones with the right due dates; a repeated won event is idempotent.
- **TC-BIZDEV-DP-003:** a deal won in another pipeline creates no project.
- **TC-BIZDEV-DP-004 (UI):** completing milestones on the project page; the project card appears on the deal page.

## Risks & Impact Review

| Risk | Severity | Mitigation | Residual |
|------|----------|------------|----------|
| The *BizDev* pipeline is renamed or deleted by an admin | Medium | The pipeline ID is stored in module config at seed time, not looked up by name; if it is missing, the subscriber logs and reports an error and creates the deal in the default pipeline. | Low |
| `lifecycle_stage` values differ per tenant dictionary | Low | Uses the customers dictionary values `opportunity` and `customer`; the seed ensures they exist. | Low |
| The upstream lead funnel lands later | Low | `create_from_call` is the single place to switch to a real lead entity. | Low |

## Final Compliance Report

The module meets the umbrella checklist:
- CRM changes go only through customers commands
- subscribers are idempotent
- no ORM relations to `customers`

## Implementation Status

| Phase | Status | Date | Notes |
|-------|--------|------|-------|
| P1 — projects, members, milestones, templates, conversion subscribers | Done | 2026-11-30 | TC-BIZDEV-DP-* passing |

Deviations:
- Flat API routes (`leads/from-call`, `settings/ensure-pipeline`, …).
- The BizDev pipeline id is stored through `moduleConfigService` (`bizdev_pipeline:<orgId>`).
- `findProjectByDeal` lives in `lib/projectLookup.ts`, so subscribers do not import the commands file (that registered commands twice in workers).
- The call-booked subscriber skips when the CRM person was deleted.

## Changelog

- **2026-11-30:** Initial draft.
- **2026-11-30:** Implemented; added Implementation Status and deviations.
