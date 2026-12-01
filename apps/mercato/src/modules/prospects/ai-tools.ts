import { z } from 'zod'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { defineAiTool } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/ai-tool-definition'
import { defineApiBackedAiTool } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/api-backed-tool'
import type { AiToolDefinition, McpToolContext } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/types'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { Prospect, ProspectCompanyFact } from './data/entities'
import { BANDS, FACT_STATUSES, WARMTH_LEVELS } from './data/constants'
import { companyDetailsSchema } from './data/validators'
import { loadCrmCompanies, loadCrmPeople } from './lib/crm'
import { PROSPECT_SERVICE_KEY, type ProspectService } from './lib/prospectService'

type ToolScope = { tenantId: string; organizationId: string }

export function requireToolScope(context: Pick<McpToolContext, 'tenantId' | 'organizationId'>): ToolScope {
  const tenantId = typeof context.tenantId === 'string' ? context.tenantId.trim() : ''
  const organizationId = typeof context.organizationId === 'string' ? context.organizationId.trim() : ''
  if (!tenantId || !organizationId) {
    throw new Error('[internal] prospects AI tools require a tenant- and organization-scoped context')
  }
  return { tenantId, organizationId }
}

function forkEm(context: McpToolContext): EntityManager {
  return (context.container.resolve('em') as EntityManager).fork()
}

const getProspectInput = z.object({ prospectId: z.string().uuid() })

const getProspectTool: AiToolDefinition = defineAiTool<unknown, unknown>({
  name: 'prospects.get_prospect',
  displayName: 'Prospects — prospect with score',
  description:
    'Return one prospect with person, company, owner, operator, Fit/Warmth/Timing scores, weighted score, band, next action, the per-criterion breakdown and the hook-matching context (confirmed facts only). Read-only.',
  tags: ['read', 'prospects'],
  isMutation: false,
  requiredFeatures: ['prospects.view'],
  inputSchema: getProspectInput,
  async handler(rawInput, context) {
    const input = getProspectInput.parse(rawInput)
    const scope = requireToolScope(context)
    const service = context.container.resolve<ProspectService>(PROSPECT_SERVICE_KEY)
    const prospect = await service.getProspect(input.prospectId, scope)
    if (!prospect) return { found: false }
    const matchContext = await service.getMatchContext(input.prospectId, scope)
    return { found: true, prospect, matchContext: matchContext?.context ?? null }
  },
})

const workListInput = z.object({
  band: z.enum(BANDS).optional(),
  strategyId: z.string().uuid().optional(),
  limit: z.number().int().min(1).max(50).default(20),
})

const listWorkListTool: AiToolDefinition = defineAiTool<unknown, unknown>({
  name: 'prospects.list_work_list',
  displayName: 'Prospects — my ranked work list',
  description:
    'List the caller\'s prospects (owner or delegated operator) ranked by weighted score, with band, next action and outreach state. Optional band and strategy filters. Read-only.',
  tags: ['read', 'prospects'],
  isMutation: false,
  requiredFeatures: ['prospects.view'],
  inputSchema: workListInput,
  async handler(rawInput, context) {
    const input = workListInput.parse(rawInput)
    const scope = requireToolScope(context)
    if (!context.userId) return { items: [] }
    const em = forkEm(context)
    const where: Record<string, unknown> = {
      ...scope,
      deletedAt: null,
      outreachState: { $nin: ['on_hold', 'converted'] },
      $or: [{ ownerUserId: context.userId }, { operatorUserId: context.userId }],
    }
    if (input.band) where.band = input.band
    if (input.strategyId) where.strategyId = input.strategyId
    const prospects = await findWithDecryption(
      em,
      Prospect,
      where as FilterQuery<Prospect>,
      { orderBy: { weightedScore: 'desc' }, limit: input.limit },
      scope,
    )
    const [people, companies] = await Promise.all([
      loadCrmPeople(em, scope, prospects.map((prospect) => prospect.customerPersonId)),
      loadCrmCompanies(em, scope, prospects.map((prospect) => prospect.customerCompanyId)),
    ])
    return {
      items: prospects.map((prospect) => ({
        id: prospect.id,
        personName: people.get(prospect.customerPersonId)?.displayName ?? null,
        companyName: companies.get(prospect.customerCompanyId)?.displayName ?? null,
        strategyId: prospect.strategyId,
        score: prospect.weightedScore ?? null,
        band: prospect.band ?? null,
        nextAction: prospect.nextAction ?? null,
        outreachState: prospect.outreachState,
      })),
    }
  },
})

const listFactsInput = z.object({
  customerCompanyId: z.string().uuid(),
  status: z.enum(FACT_STATUSES).optional(),
})

const listFactsTool: AiToolDefinition = defineAiTool<unknown, unknown>({
  name: 'prospects.list_company_facts',
  displayName: 'Prospects — company facts',
  description:
    'List the facts recorded on a CRM company with key, value, source URL, observed date, confidence and status (confirmed, likely, rejected). Read-only.',
  tags: ['read', 'prospects'],
  isMutation: false,
  requiredFeatures: ['prospects.view'],
  inputSchema: listFactsInput,
  async handler(rawInput, context) {
    const input = listFactsInput.parse(rawInput)
    const scope = requireToolScope(context)
    const facts = await findWithDecryption(
      forkEm(context),
      ProspectCompanyFact,
      {
        ...scope,
        customerCompanyId: input.customerCompanyId,
        deletedAt: null,
        ...(input.status ? { status: input.status } : {}),
      } as FilterQuery<ProspectCompanyFact>,
      { orderBy: { observedAt: 'desc' }, limit: 100 },
      scope,
    )
    return {
      items: facts.map((fact) => ({
        id: fact.id,
        key: fact.key,
        value: fact.value,
        sourceUrl: fact.sourceUrl,
        observedAt: String(fact.observedAt),
        confidence: fact.confidence ?? null,
        status: fact.status,
        origin: fact.origin,
      })),
    }
  },
})

const addCompanyInput = z.object({
  strategyId: z.string().uuid(),
  company: companyDetailsSchema,
  discoveryReason: z.string().trim().max(500).optional(),
})

const addCompanyTool = defineApiBackedAiTool<z.infer<typeof addCompanyInput>, Record<string, unknown>, Record<string, unknown>>({
  name: 'prospects.add_company',
  displayName: 'Prospects — add company to strategy',
  description:
    'Add a company to a BizDev strategy. Finds or creates the CRM company (dedupe by domain, then exact name) and creates its prospect profile. Mutation.',
  inputSchema: addCompanyInput,
  requiredFeatures: ['prospects.companies.manage'],
  isMutation: true,
  toOperation: (input) => ({ method: 'POST', path: '/prospects/companies', body: { ...input, source: 'manual' } }),
  mapResponse: (response) => (response.data && typeof response.data === 'object' ? (response.data as Record<string, unknown>) : {}),
})

const confirmFactInput = z.object({ factId: z.string().uuid() })

const confirmFactTool = defineApiBackedAiTool<z.infer<typeof confirmFactInput>, Record<string, unknown>, Record<string, unknown>>({
  name: 'prospects.confirm_fact',
  displayName: 'Prospects — confirm a Likely fact',
  description: 'Confirm a Likely company fact as is. The company\'s prospects are re-scored. Mutation.',
  inputSchema: confirmFactInput,
  requiredFeatures: ['prospects.facts.confirm'],
  isMutation: true,
  toOperation: (input) => ({ method: 'POST', path: `/prospects/facts/${encodeURIComponent(input.factId)}/confirm`, body: {} }),
  mapResponse: (response) => (response.data && typeof response.data === 'object' ? (response.data as Record<string, unknown>) : {}),
  loadBeforeRecord: async (input, context) => {
    const scope = requireToolScope(context)
    const fact = await findOneWithDecryption(
      forkEm(context),
      ProspectCompanyFact,
      { id: input.factId, ...scope, deletedAt: null } as FilterQuery<ProspectCompanyFact>,
      {},
      scope,
    )
    if (!fact) return null
    return {
      recordId: fact.id,
      entityType: 'prospects.fact',
      recordVersion: fact.updatedAt ? new Date(fact.updatedAt).toISOString() : null,
      before: { status: fact.status, key: fact.key, value: fact.value },
      after: { status: 'confirmed', key: fact.key, value: fact.value },
    }
  },
})

const setWarmthInput = z.object({
  prospectId: z.string().uuid(),
  warmthLevel: z.enum(WARMTH_LEVELS).nullable(),
})

const setWarmthTool = defineApiBackedAiTool<z.infer<typeof setWarmthInput>, Record<string, unknown>, Record<string, unknown>>({
  name: 'prospects.set_warmth',
  displayName: 'Prospects — set warmth ladder',
  description:
    'Set the owner\'s warmth ladder decision for a prospect (advocate, ally, acquaintance, connected, cold) or null to use the derived warmth. Only the owner or a manager may do this. Mutation.',
  inputSchema: setWarmthInput,
  requiredFeatures: ['prospects.warmth.set'],
  isMutation: true,
  toOperation: (input) => ({
    method: 'POST',
    path: `/prospects/prospects/${encodeURIComponent(input.prospectId)}/warmth`,
    body: { warmthLevel: input.warmthLevel },
  }),
  mapResponse: (response) => (response.data && typeof response.data === 'object' ? (response.data as Record<string, unknown>) : {}),
  loadBeforeRecord: async (input, context) => {
    const scope = requireToolScope(context)
    const prospect = await findOneWithDecryption(
      forkEm(context),
      Prospect,
      { id: input.prospectId, ...scope, deletedAt: null } as FilterQuery<Prospect>,
      {},
      scope,
    )
    if (!prospect) return null
    return {
      recordId: prospect.id,
      entityType: 'prospects.prospect',
      recordVersion: prospect.updatedAt ? new Date(prospect.updatedAt).toISOString() : null,
      before: { warmthLevel: prospect.warmthLevel ?? null },
      after: { warmthLevel: input.warmthLevel },
    }
  },
})

export const aiTools: AiToolDefinition[] = [
  getProspectTool,
  listWorkListTool,
  listFactsTool,
  addCompanyTool as AiToolDefinition,
  confirmFactTool as AiToolDefinition,
  setWarmthTool as AiToolDefinition,
]

export default aiTools
