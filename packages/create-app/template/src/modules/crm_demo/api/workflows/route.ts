import { NextResponse } from 'next/server'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { WorkflowDefinition } from '@open-mercato/core/modules/workflows/data/entities'
import { buildVisualEditorHref } from '@open-mercato/core/modules/workflows/lib/visual-editor-navigation'
import { runCrmDemoRoute, crmDemoErrorSchema, type CrmDemoScope } from '../../lib/route'
import { loadOrCreateSettings, getPricingRules } from '../../lib/settings'
import { withOrgLock } from '../../lib/orders'
import { ensureDemoWorkflows } from '../../lib/workflowsSeed'
import { DEMO_WORKFLOWS, type DemoWorkflowKey } from '../../lib/workflowsCatalog'
import { ANNA_REQUEST, calculateQuote } from '../../lib/pricing/calculate'
import type { DemoWorkflowSummary, DemoWorkflowsResponse } from '../../lib/workflowsView'

export const metadata = { GET: { requireAuth: true, requireFeatures: ['crm_demo.view'] } }

type StepRecord = { stepId?: unknown; stepName?: unknown; stepType?: unknown }
type TransitionRecord = { fromStepId?: unknown; toStepId?: unknown; transitionName?: unknown }

const text = (value: unknown): string => (typeof value === 'string' ? value : '')

async function loadSummary(em: EntityManager, scope: CrmDemoScope, key: DemoWorkflowKey, id: string | null | undefined): Promise<DemoWorkflowSummary | null> {
  if (!id) return null
  const row = await findOneWithDecryption(
    em,
    WorkflowDefinition,
    { id, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    undefined,
    scope,
  )
  if (!row) return null
  const steps = Array.isArray(row.definition?.steps) ? (row.definition.steps as StepRecord[]) : []
  const transitions = Array.isArray(row.definition?.transitions) ? (row.definition.transitions as TransitionRecord[]) : []
  return {
    id: row.id,
    key,
    workflowId: row.workflowId,
    name: row.workflowName,
    description: row.description ?? null,
    enabled: row.enabled,
    lifecycle: row.lifecycle,
    version: row.version,
    updatedAt: new Date(row.updatedAt).toISOString(),
    editorHref: buildVisualEditorHref(row.id),
    steps: steps.map((step) => ({ stepId: text(step.stepId), stepName: text(step.stepName), stepType: text(step.stepType) })),
    transitions: transitions.map((transition) => ({
      fromStepId: text(transition.fromStepId),
      toStepId: text(transition.toStepId),
      transitionName: text(transition.transitionName) || null,
    })),
    spec: DEMO_WORKFLOWS[key],
  }
}

export async function GET(req: Request) {
  return runCrmDemoRoute(req, 'workflows_failed', async ({ context }) => {
    const { em, scope, container } = context
    const settings = await loadOrCreateSettings(em, scope)
    const ids = settings.workflowIds ?? {}
    if (!ids.intake || !ids.monitoring) {
      await withOrgLock(scope, () => ensureDemoWorkflows(container, em, scope, settings))
    }
    const current = settings.workflowIds ?? {}
    const active = (
      await Promise.all([
        loadSummary(em, scope, 'intake', current.intake),
        loadSummary(em, scope, 'monitoring', current.monitoring),
      ])
    ).filter((entry): entry is DemoWorkflowSummary => entry !== null)
    const draft = await loadSummary(em, scope, 'followUp', settings.workflowDraftId)
    const calculation = calculateQuote(ANNA_REQUEST, getPricingRules(settings), settings.rulesVersion)
    const payload: DemoWorkflowsResponse = {
      active,
      drafts: draft ? [draft] : [],
      example: {
        company: 'Alder Construction',
        net: calculation.net,
        currency: calculation.currency,
        quantityM2: calculation.quantityM2,
        allowancePct: calculation.allowancePct,
        city: ANNA_REQUEST.city ?? 'Utrecht',
      },
    }
    return NextResponse.json(payload)
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Demo workflow definitions',
  methods: {
    GET: {
      summary: 'Active and draft demo workflow definitions with step metadata',
      responses: [{ status: 200, description: 'OK' }],
      errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }],
    },
  },
}
