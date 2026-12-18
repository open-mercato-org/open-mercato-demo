import type { AwilixContainer } from 'awilix'
import type { EntityManager } from '@mikro-orm/postgresql'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { WorkflowDefinition } from '@open-mercato/core/modules/workflows/data/entities'
import {
  createWorkflowDefinitionInputCheckedSchema,
  type CreateWorkflowDefinitionApiInput,
} from '@open-mercato/core/modules/workflows/data/validators'
import type { CrmDemoSettings } from '../data/entities'
import { DEMO_WORKFLOWS, type DemoWorkflowKey, type DemoWorkflowSpec } from './workflowsCatalog'
import type { CrmDemoScope } from './route'

const logger = createLogger('crm_demo').child({ component: 'workflows-seed' })

type StepType = 'START' | 'END' | 'AUTOMATED' | 'IF_ELSE' | 'WAIT_FOR_SIGNAL' | 'WAIT_FOR_TIMER' | 'USER_TASK'

type StepInput = {
  stepId: string
  stepName: string
  stepType: StepType
  description?: string
  config?: Record<string, unknown>
  signalConfig?: { signalName: string; timeout?: string }
  userTaskConfig?: { assignedToRoles: string[] }
}

type TransitionInput = {
  transitionId: string
  fromStepId: string
  toStepId: string
  transitionName?: string
  trigger: 'auto'
  priority: number
  condition?: { operator: 'AND'; rules: Array<{ field: string; operator: '=='; value: boolean }> }
}

type TriggerInput = {
  triggerId: string
  name: string
  description: string
  eventPattern: string
  enabled: false
  priority: number
}

const DEMO_TRIGGER_NOTE = 'Demo only: disabled. The Smart CRM demo runner executes this flow.'

function demoStep(spec: DemoWorkflowSpec, stepId: string, stepType: StepType, extra: Partial<StepInput> = {}): StepInput {
  const info = spec.steps.find((step) => step.stepId === stepId)
  return {
    stepId,
    stepName: info?.name ?? stepId,
    stepType,
    description: info ? `${info.role} · ${info.copy}` : undefined,
    ...extra,
  }
}

function link(fromStepId: string, toStepId: string, transitionName?: string, priority = 0, condition?: TransitionInput['condition']): TransitionInput {
  return {
    transitionId: `t_${fromStepId}_${toStepId}`,
    fromStepId,
    toStepId,
    ...(transitionName ? { transitionName } : {}),
    trigger: 'auto',
    priority,
    ...(condition ? { condition } : {}),
  }
}

function isTrue(field: string, value: boolean): TransitionInput['condition'] {
  return { operator: 'AND', rules: [{ field, operator: '==', value }] }
}

function disabledTrigger(triggerId: string, name: string, eventPattern: string): TriggerInput {
  return { triggerId, name, description: DEMO_TRIGGER_NOTE, eventPattern, enabled: false, priority: 0 }
}

function chain(stepIds: string[]): TransitionInput[] {
  return stepIds.slice(1).map((stepId, index) => link(stepIds[index], stepId))
}

export function buildDemoWorkflowInput(key: DemoWorkflowKey): CreateWorkflowDefinitionApiInput {
  const spec = DEMO_WORKFLOWS[key]
  const metadata = { category: 'Smart CRM demo', tags: ['crm_demo'], icon: spec.icon }
  if (key === 'intake') {
    return createWorkflowDefinitionInputCheckedSchema.parse({
      workflowId: spec.workflowId,
      workflowName: spec.name,
      description: spec.description,
      version: 1,
      enabled: true,
      lifecycle: 'published',
      metadata,
      definition: {
        steps: [
          { stepId: 'start', stepName: 'Start', stepType: 'START' },
          demoStep(spec, 'inbox', 'AUTOMATED'),
          demoStep(spec, 'read', 'AUTOMATED'),
          demoStep(spec, 'check', 'IF_ELSE'),
          demoStep(spec, 'price', 'AUTOMATED'),
          demoStep(spec, 'quote', 'AUTOMATED'),
          demoStep(spec, 'write', 'AUTOMATED'),
          demoStep(spec, 'ready', 'AUTOMATED'),
          demoStep(spec, 'missing', 'AUTOMATED'),
          { stepId: 'end', stepName: 'End', stepType: 'END' },
        ],
        transitions: [
          ...chain(['start', 'inbox', 'read', 'check']),
          link('check', 'price', 'Complete', 100, isTrue('request.complete', true)),
          link('check', 'missing', 'Missing data', 0),
          ...chain(['price', 'quote', 'write', 'ready', 'end']),
          link('missing', 'end'),
        ],
        triggers: [disabledTrigger('new_email', 'New email in Outlook', 'customers.deal.created')],
      },
    })
  }
  if (key === 'monitoring') {
    return createWorkflowDefinitionInputCheckedSchema.parse({
      workflowId: spec.workflowId,
      workflowName: spec.name,
      description: spec.description,
      version: 1,
      enabled: true,
      lifecycle: 'published',
      metadata,
      definition: {
        steps: [
          { stepId: 'start', stepName: 'Start', stepType: 'START' },
          demoStep(spec, 'sent', 'AUTOMATED'),
          demoStep(spec, 'move', 'AUTOMATED'),
          demoStep(spec, 'watch', 'WAIT_FOR_SIGNAL', { signalConfig: { signalName: 'crm_demo.quote.replied' } }),
          demoStep(spec, 'notify', 'AUTOMATED'),
          { stepId: 'end', stepName: 'End', stepType: 'END' },
        ],
        transitions: chain(['start', 'sent', 'move', 'watch', 'notify', 'end']),
        triggers: [disabledTrigger('quote_sent', 'Quote email sent', 'sales.quote.updated')],
      },
    })
  }
  return createWorkflowDefinitionInputCheckedSchema.parse({
    workflowId: spec.workflowId,
    workflowName: spec.name,
    description: spec.description,
    version: 1,
    enabled: false,
    lifecycle: 'draft',
    metadata,
    definition: {
      steps: [
        { stepId: 'start', stepName: 'Start', stepType: 'START' },
        demoStep(spec, 'sent', 'AUTOMATED'),
        demoStep(spec, 'wait', 'WAIT_FOR_TIMER', { config: { duration: 'P3D' } }),
        demoStep(spec, 'silent', 'IF_ELSE'),
        demoStep(spec, 'reminder', 'USER_TASK', { userTaskConfig: { assignedToRoles: ['sales'] } }),
        { stepId: 'end', stepName: 'End', stepType: 'END' },
      ],
      transitions: [
        ...chain(['start', 'sent', 'wait', 'silent']),
        link('silent', 'reminder', 'No reply', 100, isTrue('quote.replied', false)),
        link('silent', 'end', 'Replied', 0),
        link('reminder', 'end'),
      ],
      triggers: [disabledTrigger('quote_sent', 'Quote sent', 'sales.quote.updated')],
    },
  })
}

async function findDefinitionById(em: EntityManager, scope: CrmDemoScope, id: string | null | undefined): Promise<WorkflowDefinition | null> {
  if (!id) return null
  return findOneWithDecryption(
    em,
    WorkflowDefinition,
    { id, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    undefined,
    scope,
  )
}

async function resolveWorkflowId(em: EntityManager, scope: CrmDemoScope, baseId: string): Promise<{ workflowId: string; existing: WorkflowDefinition | null }> {
  const rows = await findWithDecryption(
    em,
    WorkflowDefinition,
    { workflowId: { $like: `${baseId}%` }, tenantId: scope.tenantId },
    undefined,
    { tenantId: scope.tenantId },
  )
  const own = rows.find((row) => row.organizationId === scope.organizationId && !row.deletedAt && (row.workflowId === baseId || row.workflowId.startsWith(`${baseId}.`)))
  if (own) return { workflowId: own.workflowId, existing: own }
  const taken = new Set(rows.map((row) => row.workflowId))
  if (!taken.has(baseId)) return { workflowId: baseId, existing: null }
  const suffixed = `${baseId}.${scope.organizationId.replace(/-/g, '').slice(0, 8)}`
  if (!taken.has(suffixed)) return { workflowId: suffixed, existing: null }
  return { workflowId: `${suffixed}.${Date.now().toString(36)}`, existing: null }
}

async function createDefinition(em: EntityManager, scope: CrmDemoScope, key: DemoWorkflowKey): Promise<{ id: string; created: boolean }> {
  const input = buildDemoWorkflowInput(key)
  const { workflowId, existing } = await resolveWorkflowId(em, scope, input.workflowId)
  if (existing) return { id: existing.id, created: false }
  const now = new Date()
  const record = em.create(WorkflowDefinition, {
    workflowId,
    workflowName: input.workflowName,
    description: input.description ?? null,
    version: input.version,
    definition: { ...input.definition, interpolation: 'strict' },
    metadata: input.metadata ?? null,
    enabled: input.enabled ?? true,
    kind: 'workflow',
    lifecycle: input.lifecycle ?? 'published',
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    createdBy: 'crm_demo',
    updatedBy: 'crm_demo',
    createdAt: now,
    updatedAt: now,
  })
  await em.persist(record).flush()
  return { id: record.id, created: true }
}

export async function ensureDemoWorkflows(
  _container: AwilixContainer,
  em: EntityManager,
  scope: CrmDemoScope,
  settings: CrmDemoSettings,
): Promise<void> {
  try {
    const current = settings.workflowIds ?? {}
    const next: Record<string, string> = { ...current }
    for (const key of ['intake', 'monitoring'] as const) {
      const stored = await findDefinitionById(em, scope, current[key])
      if (stored) continue
      const { id } = await createDefinition(em, scope, key)
      next[key] = id
    }
    if (next.intake !== current.intake || next.monitoring !== current.monitoring) {
      settings.workflowIds = next
      await em.flush()
    }
  } catch (err) {
    logger.warn('Could not seed the demo workflow definitions', { err: err instanceof Error ? err.message : String(err) })
  }
}

export async function createWorkflowDraft(
  _container: AwilixContainer,
  em: EntityManager,
  scope: CrmDemoScope,
  settings: CrmDemoSettings,
): Promise<{ id: string; created: boolean }> {
  const stored = await findDefinitionById(em, scope, settings.workflowDraftId)
  if (stored) return { id: stored.id, created: false }
  const result = await createDefinition(em, scope, 'followUp')
  settings.workflowDraftId = result.id
  await em.flush()
  return result
}

export async function removeWorkflowDraft(
  _container: AwilixContainer,
  em: EntityManager,
  scope: CrmDemoScope,
  settings: CrmDemoSettings,
): Promise<void> {
  const ids = new Set<string>()
  if (settings.workflowDraftId) ids.add(settings.workflowDraftId)
  const { existing } = await resolveWorkflowId(em, scope, DEMO_WORKFLOWS.followUp.workflowId)
  if (existing) ids.add(existing.id)
  for (const id of ids) {
    const record = await findDefinitionById(em, scope, id)
    if (record) em.remove(record)
  }
  settings.workflowDraftId = null
  await em.flush()
}
