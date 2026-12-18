import { NextResponse } from 'next/server'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { crmDemoErrorSchema, readJsonBody, runCrmDemoRoute } from '../../../lib/route'
import { getPricingRules, loadOrCreateSettings } from '../../../lib/settings'
import { listOrders, priorityOrders, withOrgLock } from '../../../lib/orders'
import { createWorkflowDraft } from '../../../lib/workflowsSeed'
import { validatePricingRules } from '../../../lib/pricing/calculate'
import type { PricingRules } from '../../../lib/pricing/definitions'
import { DEFAULT_CURRENCY, PRIORITY_DRAFT_THRESHOLD } from '../../../lib/constants'
import {
  assistantApplyResultSchema,
  assistantApplySchema,
  buildPrioritySummary,
  isValidAllowance,
  type AssistantApplyResult,
} from '../../../lib/assistant'

export const metadata = { POST: { requireAuth: true, requireFeatures: ['crm_demo.manage'] } }

export async function POST(req: Request) {
  return runCrmDemoRoute(req, 'assistant_apply_failed', async ({ context, translate }) => {
    const input = await readJsonBody(req, assistantApplySchema, translate)
    const result = await withOrgLock(context.scope, async (): Promise<AssistantApplyResult> => {
      const { em, scope, container } = context
      const settings = await loadOrCreateSettings(em, scope)
      if (input.action === 'add_workflow') {
        const draft = await createWorkflowDraft(container, em, scope, settings)
        if (draft.id && settings.workflowDraftId !== draft.id) {
          settings.workflowDraftId = draft.id
          await em.flush()
        }
        return { action: 'add_workflow', draftId: draft.id ?? null, created: draft.created }
      }
      if (input.action === 'priorities') {
        const created = !settings.priorityView
        if (created) {
          settings.priorityView = true
          settings.updatedAt = new Date()
          await em.flush()
        }
        const orders = await listOrders(em, scope)
        const summary = buildPrioritySummary(priorityOrders(orders, PRIORITY_DRAFT_THRESHOLD), PRIORITY_DRAFT_THRESHOLD, DEFAULT_CURRENCY)
        return { action: 'priorities', created, summary }
      }
      if (input.rulesVersion !== undefined && input.rulesVersion !== settings.rulesVersion) {
        throw new CrudHttpError(409, {
          error: translate('crm_demo.askAi.errors.pricingChanged', 'Pricing changed since the preview. Request a fresh preview.'),
        })
      }
      if (!isValidAllowance(input.value)) {
        throw new CrudHttpError(400, {
          error: translate('crm_demo.askAi.errors.invalidAllowance', 'Choose a cutting allowance between 0% and 100% in steps of 0.1%.'),
        })
      }
      const rules: PricingRules = { ...getPricingRules(settings), [input.key]: input.value }
      const problem = validatePricingRules(rules)
      if (problem) throw new CrudHttpError(400, { error: problem })
      settings.pricingRules = rules
      settings.rulesVersion = (settings.rulesVersion ?? 1) + 1
      settings.highlightRule = input.key
      settings.updatedAt = new Date()
      await em.flush()
      return { action: 'edit_pricing', key: input.key, value: input.value, pitch: Number(rules.pitch), rulesVersion: settings.rulesVersion }
    })
    return NextResponse.json(result)
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Apply an Ask AI proposal',
  methods: {
    POST: {
      summary: 'Apply an Ask AI proposal',
      description:
        'add_workflow creates (or reuses) the disabled "Quote follow-up" workflow draft; priorities enables the Top priority view and returns its summary; edit_pricing saves the cutting allowance rule, bumps the rules version and highlights the rule in the pricing engine.',
      requestBody: { contentType: 'application/json', schema: assistantApplySchema },
      responses: [{ status: 200, description: 'Applied change', schema: assistantApplyResultSchema }],
      errors: [
        { status: 400, description: 'Invalid input or pricing rules', schema: crmDemoErrorSchema },
        { status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema },
        { status: 409, description: 'Pricing changed since the preview', schema: crmDemoErrorSchema },
        { status: 500, description: 'Unexpected failure', schema: crmDemoErrorSchema },
      ],
    },
  },
}
