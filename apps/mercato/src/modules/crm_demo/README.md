# Smart CRM demo (`crm_demo`)

A presenter-driven demo of a roof-panel manufacturer's sales desk: customer
e-mails arrive, an estimator agent reads them, prices the roof, drafts a reply
with a PDF quote, and a salesperson approves and sends it — all on the real
customers deals kanban.

Spec: [`.ai/specs/2026-12-17-crm-roofing-demo.md`](../../../../../.ai/specs/2026-12-17-crm-roofing-demo.md)

## Run it

1. Enable the module in `apps/mercato/.env`:

   ```bash
   OM_ENABLE_CRM_DEMO=true
   # optional, for the "Real LLM" agent mode and LLM-backed Ask AI
   OM_AI_PROVIDER=openai
   OPENAI_API_KEY=...
   ```

2. Apply the module migration and seed the demo data:

   ```bash
   yarn generate
   yarn db:migrate
   yarn mercato crm_demo seed      # pipeline, 50 customers, 6 starting deals, workflows
   ```

3. Start the app and open **Smart CRM → Deals** (`/backend/crm-demo/deals`).

Useful CLI commands:

| Command | What it does |
|---------|--------------|
| `yarn mercato crm_demo seed` | Idempotent seed. `--tenant <id> --org <id>` to target an organization (default: the first one). |
| `yarn mercato crm_demo reset` | Removes generated orders, deals and quotes and restores the six starting cards. Saved pricing rules stay. |
| `yarn mercato crm_demo smoke --mode scripted\|llm` | Runs one order end to end (create → process → draft → send) from the terminal. |

## Presenting

The demo bar at the bottom of every backend page drives the story:

- **New order** (top right of the kanban) — a new customer e-mail lands in
  *New requests* and the agent walks it through reading, extraction, pricing,
  quote creation and drafting (~9 s). The card moves to *Drafts ready*.
- **Pause / Next step** — freeze the run or advance every active order one step.
- **Reset demo** — back to the six starting cards.
- **Demo guide** — the talk track; opening it pauses the demo.
- **Scripted agent / Real LLM** — switch the estimator. Without a working API
  key the LLM mode falls back to the scripted agent and the card says so.
- **Ask AI** — three guided requests: add a workflow, show leads that need
  attention (builds the *Top priority* view), change a pricing rule.

Open a card in *Drafts ready* to review the draft and the PDF, edit the text and
**Approve & send** — the card moves to *Quotes sent*.

The demo only advances while the browser tab is visible; a hidden tab pauses it.

## What is real and what is simulated

**Real — persisted through the platform modules**

| Area | Notes |
|------|-------|
| Deals kanban | The core `customers` pipeline. Customers, people, deals and stages are real records; cards move live through `customers.deal.*` events on the DOM Event Bridge. Drag & drop, list and filters are core features. |
| Quotes | Every order creates a real sales quote; *Approve & send* marks it sent. |
| PDF quote | Generated server-side from the actual calculation. |
| Pricing engine | A working calculator (panels, coil, cutting allowance, costing, materials). Settings are saved per organization, CSV import/export works, and every new quote is priced by it. |
| Real LLM mode | Sends the e-mail to the configured model for structured extraction and writes the reply with it. |
| Workflows | Stored as real `workflows` definitions, visible in the standard workflow editor. |
| Reply notification | A real in-app notification. |

**Simulated — demo only**

| Area | Notes |
|------|-------|
| Inbound e-mail | No mailbox. *New order* generates a fictional customer and an e-mail from a template; *Simulate reply* injects a canned customer answer. |
| Outbound e-mail | Nothing is sent. Customers use `.example` addresses; "sent" is a status change plus an activity entry. |
| Scripted agent | Regex extraction and a templated reply. Reliable only for e-mails in the format the demo generates. |
| Processing pace | Agent steps are advanced by the browser calling `/api/crm_demo/runner/tick` every 400 ms, not by a background queue. |
| Workflow execution | The definitions are real, but the workflow engine does not run them; the order flow is the demo's own state machine. |
| Integrations | A static catalogue of 100 apps with logos, no connections behind it. |
| Permissions | The matrix is stored in the demo settings only and does not change real roles or access. |
| Ask AI | Three scripted intents. With an LLM configured the model only classifies which intent was asked. The applied action is real: it saves the workflow draft or the pricing rule. |
| Top priority | A view computed from demo data, not a platform report. |

## Changes outside this module

- `customers` deal events broadcast to the browser (`clientBroadcast`), and the
  pipeline page refreshes lanes live (debounced) on `customers.deal.*`.
- Kanban parts carry `data-kanban-part` attributes (`quick-add`, `add-stage`,
  `filters`) so the demo can hide them while the deck is on.
- `modules.ts` ranks the *Smart CRM* nav group first via
  `overrides.nav.groupOrder` when the module is enabled.

The app consumes `@open-mercato/core` from `packages/core/dist`; after editing
core, rebuild it (`cd packages/core && yarn build`) and restart the dev server.

## Tests

```bash
cd apps/mercato && yarn test src/modules/crm_demo   # unit tests
yarn test:integration --grep TC-CRM-DEMO-001       # Playwright order flow (repo root)
```
