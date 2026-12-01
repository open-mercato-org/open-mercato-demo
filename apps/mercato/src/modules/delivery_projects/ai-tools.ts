import { z } from 'zod'
import { defineAiTool } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/ai-tool-definition'
import { createAiApiOperationRunner, type AiToolExecutionContext } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/ai-api-operation-runner'
import type { AiToolDefinition, McpToolContext } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/types'
import { DELIVERY_PROJECTS_SERVICE_DI_KEY, PROJECT_STATUSES } from './data/constants'
import type { DeliveryProjectsService, ProjectDetails, ProjectSummary } from './lib/projectsService'
import type { DeliveryScope } from './lib/runtime'

export function requireToolScope(context: Pick<McpToolContext, 'tenantId' | 'organizationId'>): DeliveryScope {
  const tenantId = typeof context.tenantId === 'string' ? context.tenantId.trim() : ''
  const organizationId = typeof context.organizationId === 'string' ? context.organizationId.trim() : ''
  if (!tenantId || !organizationId) {
    throw new Error('[internal] delivery_projects AI tools require a tenant- and organization-scoped context')
  }
  return { tenantId, organizationId }
}

function resolveService(context: McpToolContext): DeliveryProjectsService {
  return context.container.resolve<DeliveryProjectsService>(DELIVERY_PROJECTS_SERVICE_DI_KEY)
}

const listProjectsInputSchema = z.object({
  status: z.enum(PROJECT_STATUSES).optional().describe('Only projects in this status.'),
  customerCompanyId: z.string().uuid().optional().describe('Only projects for this CRM company id.'),
  dealId: z.string().uuid().optional().describe('Only the project created from this CRM deal id.'),
  limit: z.number().int().min(1).max(50).optional().describe('Maximum number of projects (default 20).'),
})

const getProjectInputSchema = z.object({
  projectId: z.string().uuid().describe('Delivery project id.'),
})

const completeMilestoneInputSchema = z.object({
  milestoneId: z.string().uuid().describe('Id of the milestone to mark done.'),
})

type CompleteMilestoneResult = {
  milestoneId: string
  projectId: string
  status: string
  commandName: string
}

const listProjectsTool: AiToolDefinition = defineAiTool<unknown, { items: ProjectSummary[] }>({
  name: 'delivery_projects.list_projects',
  displayName: 'Delivery projects — list',
  description:
    'List delivery projects (most recently updated first) with status, CRM deal/company/person ids, owner, start date and milestone progress (total/done/skipped/open). Read-only.',
  tags: ['read', 'delivery_projects'],
  isMutation: false,
  requiredFeatures: ['delivery_projects.view'],
  inputSchema: listProjectsInputSchema as z.ZodType<unknown>,
  async handler(rawInput, context) {
    const input = listProjectsInputSchema.parse(rawInput)
    const items = await resolveService(context).listProjects(requireToolScope(context), input)
    return { items }
  },
})

const getProjectTool: AiToolDefinition = defineAiTool<unknown, { project: ProjectDetails | null }>({
  name: 'delivery_projects.get_project',
  displayName: 'Delivery projects — details',
  description:
    'Return one delivery project with its team (user ids and roles lead/member/sponsor) and milestone checklist (title, due date, status, completion stamp). Read-only.',
  tags: ['read', 'delivery_projects'],
  isMutation: false,
  requiredFeatures: ['delivery_projects.view'],
  inputSchema: getProjectInputSchema as z.ZodType<unknown>,
  async handler(rawInput, context) {
    const input = getProjectInputSchema.parse(rawInput)
    const project = await resolveService(context).getProject(requireToolScope(context), input.projectId)
    return { project }
  },
})

const completeMilestoneTool: AiToolDefinition = defineAiTool<unknown, CompleteMilestoneResult>({
  name: 'delivery_projects.complete_milestone',
  displayName: 'Delivery projects — complete milestone',
  description:
    'Mark one project milestone as done. Mutation tool — routes through the approval gate. Records who completed it and when.',
  tags: ['write', 'delivery_projects'],
  isMutation: true,
  requiredFeatures: ['delivery_projects.manage'],
  inputSchema: completeMilestoneInputSchema as z.ZodType<unknown>,
  loadBeforeRecord: async (rawInput, context) => {
    const input = completeMilestoneInputSchema.parse(rawInput)
    const milestone = await resolveService(context).getMilestone(requireToolScope(context), input.milestoneId)
    if (!milestone) return null
    return {
      recordId: milestone.id,
      entityType: 'delivery_projects.milestone',
      recordVersion: milestone.updatedAt.toISOString(),
      before: { status: milestone.status, title: milestone.title },
      after: { status: 'done', title: milestone.title },
    }
  },
  async handler(rawInput, context) {
    const input = completeMilestoneInputSchema.parse(rawInput)
    const scope = requireToolScope(context)
    const milestone = await resolveService(context).getMilestone(scope, input.milestoneId)
    if (!milestone) throw new Error(`Milestone "${input.milestoneId}" is not accessible to the caller.`)
    const runner = createAiApiOperationRunner(context as AiToolExecutionContext)
    const response = await runner.run<{ id?: string; status?: string }>({
      method: 'POST',
      path: `/delivery_projects/milestones/${encodeURIComponent(milestone.id)}/complete`,
      body: {},
    })
    if (!response.success) throw new Error(response.error ?? 'Failed to complete milestone')
    return {
      milestoneId: milestone.id,
      projectId: milestone.projectId,
      status: response.data?.status ?? 'done',
      commandName: 'delivery_projects.milestone.complete',
    }
  },
})

export const aiTools: AiToolDefinition[] = [listProjectsTool, getProjectTool, completeMilestoneTool]

export default aiTools
