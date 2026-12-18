# Smart CRM roofing demo (`crm_demo`)

- **Date:** 2026-12-17
- **Status:** In implementation (autonomous overnight run)
- **Branch:** `feat/crm-demo` (contains upstream PR #12281 enterprise `access_scopes` merged in)
- **Source analysis:** `~/Documents/Open Mercato/Features/CRM/Open-Mercato-CRM-demo` (HTML prototype `Open-Mercato-Roofing-CRM.html`, `Presenter-notes.md`, `Demo-customers.csv`, `Production-example.csv`, `source/*.js`)

## TLDR

Rebuild the "Smart CRM for B2B" roofing HTML prototype on real Open Mercato modules. A roofing manufacturer receives quote requests by e-mail; an estimator agent (choice: **scripted agent** or **real LLM**) reads the e-mail, extracts roof measurements, checks completeness, prices the job with a configurable **pricing engine**, creates a real **sales quote** with a **PDF**, drafts a reply, and a salesperson approves and sends it from the **real deals kanban**. A customer reply on a sent quote raises a notification and lands in a **Top priority** view. Workflows, Ask AI (3 operations), an Integrations catalog and cell-level Permissions round off the presentation.

All demo code lives in one opt-in app module `apps/mercato/src/modules/crm_demo` (`OM_ENABLE_CRM_DEMO=true`). Platform changes are limited to small, generic, additive fixes on the deals kanban.

## Decisions taken (autonomous, recorded for review)

| Question | Decision |
| --- | --- |
| Kanban | Use the **real** customers deals kanban (`/backend/customers/deals/pipeline`). Seed a 3-stage pipeline *Roofing sales*: New requests → Drafts ready → Quotes sent. Replace the deal card through the existing component host `section:customers.deals.pipelineCard` with a **wrapper** that renders the prototype card only for deals that carry `_crmDemo` enrichment, otherwise the stock card. |
| Kanban platform fixes | (1) live refresh: `customers.deal.created/updated/deleted` get `clientBroadcast: true`, kanban listens and re-fetches (debounced); (2) lanes follow the newest card when scrolled to the bottom and show a **Latest** pill when the user scrolled up. Both are generic, additive. |
| Extraction / reply writing | Per-tenant setting `agentMode: 'scripted' | 'llm'`, switchable from the demo deck. Scripted = deterministic parser + templates (offline, repeatable). LLM = structured-output call through the app's configured provider (`OM_AI_PROVIDER`/`OM_AI_MODEL`); on any LLM error the order falls back to scripted and the card shows a small note. |
| Processing clock | Server-authoritative step machine on `crm_demo_orders` (`step`, `step_elapsed_ms`, `step_started_at`). The demo deck (layout-injected widget, survives navigation) calls `POST /api/crm_demo/runner/tick` every ~400 ms while any order is processing. Pause/Resume/Next step are server flags, so every open tab agrees. Prototype timings: read 1.2 s, extract 1.4, verify 1.1, price 1.3, prepare 1.2, write 1.7, attach 1.1. LLM work is started on step entry and the step cannot complete until its result is stored. |
| Quotes | Real `SalesQuote` + lines created through the sales command bus, `metadata.crmDemo = { orderId, dealId, quoteNumber }`. Numbering Q-1048, Q-1049… is kept on the order (and on the quote when the command accepts it). Sending marks the quote `sent`. |
| PDF | Generated on demand with `pdf-lib` (already a core dependency): `GET /api/crm_demo/orders/:id/pdf`. |
| E-mail sending | Simulated: approval stores the approved subject/body/time and moves the deal. No real mailbox. |
| Customer reply / Teams | "Simulate customer reply" stores a reply on the order, raises an in-app notification `crm_demo.quote.replied`, and – when the mock *Microsoft Teams* integration is connected – shows a Teams message preview. No real Teams connector. |
| Ask AI | Custom right-side panel (layout widget, keeps the conversation across pages). Exactly three operations: add workflow draft, which leads need attention (creates/refreshes **Top priority**), edit pricing rule (preview before/after, Apply & save / Cancel). Scripted mode = EN/PL phrase matching; LLM mode = intent classification by the LLM into the same three operations. Unknown requests list the three capabilities and change nothing. |
| Workflows | Two real `WorkflowDefinition` rows seeded (*New deal intake*, *Quote monitoring*), rendered read-only with step details on a demo page with **Active / Drafts** tabs. Ask AI creates a real draft definition (disabled) *Quote follow-up*. The definitions document the flow; the demo runner executes it (no workflow engine dependency at runtime). |
| Integrations | Demo catalog page: 100 apps / 10 categories with offline icons from the prototype, 6 connected at start, search + category + state filters, local (DB-persisted) connect toggles. Teams toggle gates the reply notification preview. |
| Permissions | Demo page mirroring the prototype matrix (10 users, 8 groups × 5 targets, view/edit per cell, edit implies view, Save/Cancel, counts 34/79). Persisted per tenant. Links to the real enterprise **Access scopes → Field policies** page (PR #12281) for actual enforcement. |
| Look & feel | Prototype design: Geist font, monochrome ink `#1d1d1d`, near-black primary, neutral greys, 8–15 px radii, flat cards. Applied as a CSS-variable theme override injected by `crm_demo` (`backend:layout:top`) so it is scoped to the opt-in module and needs no template sync. |
| Navigation | `crm_demo` sidebar group "Smart CRM": Deals (redirect to the roofing pipeline), Quotes, Pricing engine, Workflows, Integrations, Permissions. Top priority appears as an extra view tab on the kanban once created. |

## Data model (`crm_demo`, tenant + organization scoped, `updated_at` everywhere)

`crm_demo_orders` – one row per demo deal: `deal_id`, `company_id`, `person_id`, `quote_id`, `order_number` (1048…), `kind` (`seed`/`generated`), company/contact/e-mail/project/city/subject snapshots, `inbound_body`, `extracted` (jsonb: `areaM2`, `panel`, `pitchDeg`, `ridgeM`, `city`), `missing` (jsonb), `missing_request`, `step`, `step_elapsed_ms`, `step_started_at`, `agent_mode`, `agent_note`, `calculation` (jsonb), `rules_version`, `quote_number`, `quote_total`, `draft_subject`, `draft_body`, `sent_subject`, `sent_body`, `sent_at`, `reply_body`, `reply_received_at`, `reply_reviewed_at`, `created_at`, `updated_at`, `deleted_at`.

`crm_demo_settings` – one row per organization: `pricing_rules` (jsonb), `rules_version`, `agent_mode`, `paused`, `next_order_number`, `customer_cursor`, `integrations` (jsonb), `permissions` (jsonb), `priority_view` (bool), `workflow_draft_id`, `updated_at`.

No ORM relations to other modules – ids only.

## API (`/api/crm_demo/*`, `requireAuth` + `crm_demo.view` / `crm_demo.manage`)

- `GET state` – settings summary + all orders (card summaries) + counters.
- `POST orders` – New order (next customer from the 50-company pool, numbering wraps by company, never by id).
- `POST runner/tick`, `POST runner/pause`, `POST runner/resume`, `POST runner/step`, `POST runner/reset`.
- `GET orders/:id`, `PUT orders/:id/draft`, `POST orders/:id/send`, `GET orders/:id/pdf`, `POST orders/:id/simulate-reply`, `POST orders/:id/mark-reviewed`.
- `GET/PUT settings/pricing`, `POST settings/pricing/import` (CSV, full `key,parameter,value,unit,options` or short `code,standard_eur,volume_eur`), `GET settings/pricing/export`.
- `PUT settings/agent-mode`, `GET/PUT integrations`, `GET/PUT permissions`.
- `POST assistant` – Ask AI (returns a proposal), `POST assistant/apply`.
- `GET priority` – Top priority list (unread replies → incomplete requests → drafts ≥ 5 000 EUR net by amount desc).
- Response enricher on `customers.deal` adds `_crmDemo` summary to deal list/detail responses.

## Pricing engine

Port of the prototype `costing.js`: 145 parameters in 12 sections (Product catalogue, Panel dimensions & tooling, Roof geometry & cutting, Coil stock & surface finish, Insulated panel build-up, Production routing, Underlay & separation layers, Adhesives/tapes/sealants, Clips/screws/washers, Flashings & edge trims, Packing & delivery, Commercial terms). Pure `calculate(order, rules)` in `lib/pricing.ts` with unit tests pinning the presenter-notes numbers: default Q-1048 = **8 316.00 EUR**; 12 % allowance = **8 466 EUR**; example CSV = **8 602.00 EUR**; `Production-example.csv` = **8 lines, 7 104.16 EUR, 30 days**. Orders keep the calculation and rules version captured when they were priced.

## UI (prototype parity, simplified)

- **Deals (kanban)** – prototype cards: logo initial, company, contact, time/#id, subject, facts or excerpt, quote link with amount, bottom status line (progress for processing, *Draft ready*, *Quote sent*, *Customer replied*, *Waiting for pitch/dimensions*). Card header opens **Customer request** (original e-mail with highlighted extracted values, extracted fields, AI activity, missing-data request). Quote link opens Quotes. Bottom line opens the **draft review** dialog (thread: original e-mail + editable reply, recipient, `Q-xxxx.pdf` attachment, Approve & send, Cmd/Ctrl+Enter, Escape) or the read-only **Sent email**. Header action **New order**.
- **Demo deck** (fixed footer, layout widget): state indicator, step timeline of the latest order, counters (Quotes created / Processing / Drafts ready / Sent), Pause/Resume, Next step, Reset demo, Demo guide, agent mode switch (Scripted / Real LLM), Ask AI toggle.
- **Quotes** – list + selected document (lines, quantities, unit prices, validity, totals), calculation breakdown, original request, Download PDF, reply progress.
- **Pricing engine** – sections with search and jump list, editor, live preview (sales / costing / materials), Restore defaults, Save rules, Import CSV (choose file / use example), Export rules; highlighted field after Ask AI edit.
- **Workflows** – Active (2) / Drafts tabs, clickable graph steps with side panel (role, data, example), missing-data branch switching between Northline (pitch) and Forma (area), Quote monitoring with sent-quote picker + Simulate customer reply + Teams preview + Open reply.
- **Integrations**, **Permissions** – as in decisions.

## Seed / reset

`yarn mercato crm_demo seed --tenant <id> --org <id>` (and automatic seed on tenant creation when the module is enabled): pipeline + stages, 50 companies with contacts (`Demo-customers.csv`), the six starting deals (Northline Homes and Forma Studio waiting for data; Summit Works and Fieldstone Build in Drafts ready; Meridian Group and Arc Projects in Quotes sent), settings with default pricing rules, two workflow definitions, the presenter role. `POST runner/reset` removes generated orders/deals/quotes, restores the six cards and numbering, keeps saved pricing rules, clears Ask AI, workflow draft, priority view, restores integrations and permissions.

## Integration coverage

API: `orders` create → tick to draft → `send` → `simulate-reply` → `priority` → `mark-reviewed`; pricing save + import changes the next quote only; reset. UI: kanban shows new card and moves it to Drafts ready and Quotes sent. Unit tests: pricing numbers, scripted extractor, phrase matcher.

## Risks

- LLM latency can exceed the step budget – mitigated by step gating and scripted fallback.
- Polling tick from multiple tabs – tick is idempotent (state transitions computed from stored elapsed time; row-level update guarded by expected step).
- Kanban refetch frequency during bursts – debounced to ≥ 300 ms.

## Changelog

- 2026-12-17 – created; decisions taken autonomously per user request (overnight implementation).
- 2026-12-18 – implemented. Deviations: no "Latest" pill, the kanban keeps the newest-first sort; the New order button lives in the `section:customers.deals.viewTabs` wrapper (the pipeline page has no header spot); demo workflow definitions are written through the ORM plus the workflows validator because the command needs a user; the core kanban gained additive `data-kanban-part` attributes (`quick-add`, `add-stage`, `filters`) so the demo can hide those controls; LLM mode falls back to the scripted agent when no working provider key is configured.
