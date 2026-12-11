import type { EntityManager } from '@mikro-orm/postgresql'
import type { AppContainer } from '@open-mercato/shared/lib/di/container'
import type { WorkflowDefinitionAuthoring } from '@open-mercato/core/modules/workflows/lib/owned-definition'
import { ProcessDefinition } from '@open-mercato/enterprise/modules/agent_orchestrator/data/entities'
import {
  processDefinitionCreateSchema,
  type ProcessTrigger,
} from '@open-mercato/enterprise/modules/agent_orchestrator/data/validators'
import type { WorkflowDefinitionData } from '@open-mercato/core/modules/workflows/data/entities'
import {
  SELENA_CLAIM_PROCESS_NAME,
  SELENA_CLAIM_WORKFLOW_GRANTED_FEATURES,
  SELENA_LOT_ALERT_PROCESS_NAME,
  SELENA_LOT_ALERT_WORKFLOW_GRANTED_FEATURES,
  SELENA_LOT_ALERT_WORKFLOW_ID,
  SELENA_PRIMARY_ORG_KEY,
  selenaClaimWorkflowId,
  SELENA_DEMO_CURRENCY,
  SELENA_DEMO_MODULE_ID,
  SELENA_ORGS,
} from './constants'
import { buildClaimHandlingWorkflowDefinition, SELENA_CLAIM_MILESTONES } from './claimHandlingWorkflow'
import { buildLotAlertWorkflowDefinition, SELENA_LOT_ALERT_MILESTONES, SELENA_LOT_ALERT_TRIGGER_EVENT } from './lotAlertWorkflow'
import type { SeedLogger, SelenaTenantState } from './seedTenant'

const HOUR_MS = 60 * 60 * 1000

export const SELENA_CLAIM_TRIGGER_EVENT = 'warranty_claims.claim.submitted'

export function buildClaimProcessDefinitionInput(workflowId: string) {
  const triggers: ProcessTrigger[] = [
    {
      kind: 'event',
      eventPattern: SELENA_CLAIM_TRIGGER_EVENT,
      config: { contextMapping: [{ targetKey: 'claimId', sourceExpression: 'claimId' }] },
      priority: 0,
      enabled: true,
    },
  ]
  return processDefinitionCreateSchema.parse({
    name: SELENA_CLAIM_PROCESS_NAME,
    description: 'Selena demo: claim intake, AI research, AI proposal, rule gate, human approval, customer reply.',
    workflowMode: 'workflow',
    workflowId,
    inputSchema: {
      type: 'object',
      required: ['claimId'],
      properties: { claimId: { type: 'string' } },
    },
    triggers,
    milestones: SELENA_CLAIM_MILESTONES.map((milestone) => ({ ...milestone })),
    uiMetadata: { module: SELENA_DEMO_MODULE_ID },
    goal: 'Resolve winter warranty claims within 48 h, with at least 60% closed on the AI proposal alone and under 0.10 USD of AI per claim.',
    kpis: [
      { id: 'sla', indicator: 'sla_attainment', target: 0.9, warnAt: 0.8, slaHours: 48 },
      { id: 'ai_resolution', indicator: 'ai_resolution_rate', target: 0.6, warnAt: 0.45 },
      { id: 'e2e_time', indicator: 'e2e_resolution_time', target: 24 * HOUR_MS, warnAt: 48 * HOUR_MS, statistic: 'p95' },
      { id: 'cost_per_case', indicator: 'cost_per_case', target: 100_000, warnAt: 200_000, statistic: 'avg' },
      { id: 'correctness', indicator: 'correctness', target: 0.85, warnAt: 0.7 },
      { id: 'user_edits', indicator: 'max_user_edits', target: 1, warnAt: 2, statistic: 'p95' },
      { id: 'value_to_cost', indicator: 'value_to_cost', target: 2000, warnAt: 1000 },
    ],
    valueModel: { kind: 'subject_value', currency: SELENA_DEMO_CURRENCY, label: 'Claim value handled' },
    enabled: true,
  })
}

export function buildLotAlertProcessDefinitionInput() {
  const triggers: ProcessTrigger[] = [
    {
      kind: 'event',
      eventPattern: SELENA_LOT_ALERT_TRIGGER_EVENT,
      config: {
        contextMapping: [
          { targetKey: 'alertId', sourceExpression: 'alertId' },
          { targetKey: 'lotNumber', sourceExpression: 'lotNumber' },
        ],
      },
      priority: 0,
      enabled: true,
    },
  ]
  return processDefinitionCreateSchema.parse({
    name: SELENA_LOT_ALERT_PROCESS_NAME,
    description: 'Selena demo: deterministic lot cluster rule, AI quality summary, proposed lot block and lab task, quality manager decision.',
    workflowMode: 'workflow',
    workflowId: SELENA_LOT_ALERT_WORKFLOW_ID,
    inputSchema: {
      type: 'object',
      required: ['alertId', 'lotNumber'],
      properties: { alertId: { type: 'string' }, lotNumber: { type: 'string' } },
    },
    triggers,
    milestones: SELENA_LOT_ALERT_MILESTONES.map((milestone) => ({ ...milestone })),
    uiMetadata: { module: SELENA_DEMO_MODULE_ID },
    goal: 'Contain a defective production lot within one working day of the cluster signal, with the quality manager deciding on an AI summary.',
    kpis: [
      { id: 'sla', indicator: 'sla_attainment', target: 0.95, warnAt: 0.85, slaHours: 24 },
      { id: 'e2e_time', indicator: 'e2e_resolution_time', target: 8 * HOUR_MS, warnAt: 24 * HOUR_MS, statistic: 'p95' },
      { id: 'cost_per_case', indicator: 'cost_per_case', target: 200_000, warnAt: 400_000, statistic: 'avg' },
      { id: 'correctness', indicator: 'correctness', target: 0.8, warnAt: 0.6 },
    ],
    enabled: true,
  })
}

type WorkflowSeed = {
  workflowId: string
  name: string
  definition: WorkflowDefinitionData
  grantedFeatures: readonly string[]
}

export async function ensureWorkflowDefinition(
  container: AppContainer,
  em: EntityManager,
  tenant: SelenaTenantState,
  organizationId: string,
  seed: WorkflowSeed,
): Promise<void> {
  const { workflowId } = seed
  const authoring = container.resolve<WorkflowDefinitionAuthoring>('workflowDefinitionAuthoring')
  const result = await authoring.upsertOwnedDefinition(em, {
    ownerModule: SELENA_DEMO_MODULE_ID,
    ownerId: workflowId,
    workflowId,
    workflowName: seed.name,
    description: 'Generated by the selena_demo module. Re-running the seed overwrites manual edits.',
    definition: seed.definition,
    grantedFeatures: [...seed.grantedFeatures],
    enabled: true,
    tenantId: tenant.tenantId,
    organizationId,
    actorUserId: tenant.adminUserId,
  })
  if (!result.ok) throw new Error('[internal] A workflow with a Selena workflow id exists and is owned by someone else')
}

export async function ensureProcessDefinition(
  em: EntityManager,
  tenant: SelenaTenantState,
  organizationId: string,
  workflowId: string,
  input: ReturnType<typeof buildClaimProcessDefinitionInput>,
): Promise<void> {
  const existing = await em.findOne(ProcessDefinition, {
    tenantId: tenant.tenantId,
    organizationId,
    workflowId,
    deletedAt: null,
  })
  const keepsOwnGoal = Boolean(existing && (existing.goal || (existing.kpis && existing.kpis.length > 0)))
  const values = {
    ...(keepsOwnGoal ? {} : { goal: input.goal ?? null, kpis: input.kpis ?? [], valueModel: input.valueModel ?? null }),
    name: input.name,
    description: input.description ?? null,
    workflowId,
    inputSchema: input.inputSchema ?? null,
    triggers: input.triggers ?? [],
    milestones: input.milestones ?? [],
    uiMetadata: input.uiMetadata ?? null,
    enabled: true,
  }
  if (existing) {
    em.assign(existing, values)
  } else {
    em.persist(
      em.create(ProcessDefinition, {
        ...values,
        tenantId: tenant.tenantId,
        organizationId,
        createdBy: tenant.adminUserId,
      }),
    )
  }
  await em.flush()
}

export async function seedSelenaClaimProcess(params: {
  em: EntityManager
  container: AppContainer
  tenant: SelenaTenantState
  log: SeedLogger
}): Promise<void> {
  for (const org of SELENA_ORGS) {
    const organizationId = params.tenant.orgIds[org.key]
    const workflowId = selenaClaimWorkflowId(org.key)
    await ensureWorkflowDefinition(params.container, params.em, params.tenant, organizationId, {
      workflowId,
      name: SELENA_CLAIM_PROCESS_NAME,
      definition: buildClaimHandlingWorkflowDefinition(),
      grantedFeatures: SELENA_CLAIM_WORKFLOW_GRANTED_FEATURES,
    })
    await ensureProcessDefinition(params.em, params.tenant, organizationId, workflowId, buildClaimProcessDefinitionInput(workflowId))
  }
  params.log(`Claim handling workflow and process definition ensured (${SELENA_ORGS.length} organizations)`)
  const alertOrganizationId = params.tenant.orgIds[SELENA_PRIMARY_ORG_KEY]
  await ensureWorkflowDefinition(params.container, params.em, params.tenant, alertOrganizationId, {
    workflowId: SELENA_LOT_ALERT_WORKFLOW_ID,
    name: SELENA_LOT_ALERT_PROCESS_NAME,
    definition: buildLotAlertWorkflowDefinition(),
    grantedFeatures: SELENA_LOT_ALERT_WORKFLOW_GRANTED_FEATURES,
  })
  await ensureProcessDefinition(params.em, params.tenant, alertOrganizationId, SELENA_LOT_ALERT_WORKFLOW_ID, buildLotAlertProcessDefinitionInput())
  params.log('Lot quality alert workflow and process definition ensured')
}
