import { z } from 'zod'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findOneWithDecryption, findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { defineAiTool } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/ai-tool-definition'
import { createAiApiOperationRunner, type AiToolExecutionContext } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/ai-api-operation-runner'
import type { AiToolDefinition, McpToolContext } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/types'
import { DRAFT_STATUSES, TEXT_LIMITS, TOUCH_ACTIONS, TOUCH_CHANNELS, TOUCH_OUTCOMES } from './data/constants'
import { OutreachDraft, OutreachTouch } from './data/entities'
import { serializeDraft, serializeTouch, type DraftSnapshot, type TouchSnapshot } from './lib/serialization'
import type { OutreachScope } from './lib/runtime'

function requireToolScope(context: Pick<McpToolContext, 'tenantId' | 'organizationId'>): OutreachScope {
  const tenantId = typeof context.tenantId === 'string' ? context.tenantId.trim() : ''
  const organizationId = typeof context.organizationId === 'string' ? context.organizationId.trim() : ''
  if (!tenantId || !organizationId) {
    throw new Error('[internal] outreach AI tools require a tenant- and organization-scoped context')
  }
  return { tenantId, organizationId }
}

function forkEm(context: McpToolContext): EntityManager {
  return context.container.resolve<EntityManager>('em').fork()
}

const listDraftsInputSchema = z.object({
  prospectId: z.string().uuid().optional().describe('Only drafts for this prospect id.'),
  customerPersonId: z.string().uuid().optional().describe('Only drafts for this CRM person id.'),
  status: z.enum(DRAFT_STATUSES).optional().describe('Only drafts in this status.'),
  limit: z.number().int().min(1).max(50).optional().describe('Maximum number of drafts (default 20).'),
})

const listTouchesInputSchema = z.object({
  prospectId: z.string().uuid().optional().describe('Only touches for this prospect id.'),
  customerPersonId: z.string().uuid().optional().describe('Only touches for this CRM person id.'),
  limit: z.number().int().min(1).max(100).optional().describe('Maximum number of touches (default 30).'),
})

const logTouchInputSchema = z.object({
  prospectId: z.string().uuid().describe('Prospect the touch belongs to.'),
  draftId: z.string().uuid().optional().describe('Approved draft that was sent by a person (marks it sent).'),
  channel: z.enum(TOUCH_CHANNELS).describe('Where the touch happened.'),
  action: z.enum(TOUCH_ACTIONS).describe('What was done.'),
  outcome: z.enum(TOUCH_OUTCOMES).optional().describe('Outcome; defaults to pending.'),
  occurredAt: z.string().datetime().optional().describe('When it happened (ISO); defaults to now.'),
  text: z.string().max(TEXT_LIMITS.touchText).optional().describe('Text that was sent (refused when longer than 3000 characters).'),
  note: z.string().max(TEXT_LIMITS.touchNote).optional().describe('Internal note (max 1000 characters).'),
})

const listDraftsTool: AiToolDefinition = defineAiTool<unknown, { items: DraftSnapshot[] }>({
  name: 'outreach.list_drafts',
  displayName: 'Outreach — list drafts',
  description:
    'List outreach message drafts (newest first) with channel, status (pending_approval, approved, sent, discarded, superseded), hook, match reason, confirmed facts and published figures used. Read-only. Approving a draft is a human-only action and is not available as a tool.',
  tags: ['read', 'outreach'],
  isMutation: false,
  requiredFeatures: ['outreach.view'],
  inputSchema: listDraftsInputSchema as z.ZodType<unknown>,
  async handler(rawInput, context) {
    const input = listDraftsInputSchema.parse(rawInput)
    const scope = requireToolScope(context)
    const where: Record<string, unknown> = { ...scope, deletedAt: null }
    if (input.prospectId) where.prospectId = input.prospectId
    if (input.customerPersonId) where.customerPersonId = input.customerPersonId
    if (input.status) where.status = input.status
    const drafts = await findWithDecryption(
      forkEm(context),
      OutreachDraft,
      where as FilterQuery<OutreachDraft>,
      { orderBy: { createdAt: 'desc' }, limit: input.limit ?? 20 },
      scope,
    )
    return { items: drafts.map(serializeDraft) }
  },
})

const listTouchesTool: AiToolDefinition = defineAiTool<unknown, { items: TouchSnapshot[] }>({
  name: 'outreach.list_touches',
  displayName: 'Outreach — touch log',
  description:
    'List logged touches (newest first): channel, action, outcome, sender (who did it) and owner, occurred and follow-up due dates, linked draft and CRM interaction. Read-only.',
  tags: ['read', 'outreach'],
  isMutation: false,
  requiredFeatures: ['outreach.view'],
  inputSchema: listTouchesInputSchema as z.ZodType<unknown>,
  async handler(rawInput, context) {
    const input = listTouchesInputSchema.parse(rawInput)
    const scope = requireToolScope(context)
    const where: Record<string, unknown> = { ...scope, deletedAt: null }
    if (input.prospectId) where.prospectId = input.prospectId
    if (input.customerPersonId) where.customerPersonId = input.customerPersonId
    const touches = await findWithDecryption(
      forkEm(context),
      OutreachTouch,
      where as FilterQuery<OutreachTouch>,
      { orderBy: { occurredAt: 'desc' }, limit: input.limit ?? 30 },
      scope,
    )
    return { items: touches.map(serializeTouch) }
  },
})

type LogTouchResult = { touchId: string; outreachState: string | null; commandName: string }

const logTouchTool: AiToolDefinition = defineAiTool<unknown, LogTouchResult>({
  name: 'outreach.log_touch',
  displayName: 'Outreach — log touch',
  description:
    'Log a touch that a person already performed outside the app (e.g. "sent the approved DM", "reply: call booked"). Mutation tool — routes through the approval gate and runs as the calling user, who must be the prospect owner or operator. Refused with connection_pending while a connection request awaits its outcome. Never sends anything.',
  tags: ['write', 'outreach'],
  isMutation: true,
  requiredFeatures: ['outreach.touches.log'],
  inputSchema: logTouchInputSchema as z.ZodType<unknown>,
  loadBeforeRecord: async (rawInput, context) => {
    const input = logTouchInputSchema.parse(rawInput)
    const scope = requireToolScope(context)
    if (!input.draftId) return null
    const draft = await findOneWithDecryption(
      forkEm(context),
      OutreachDraft,
      { ...scope, id: input.draftId, deletedAt: null } as FilterQuery<OutreachDraft>,
      {},
      scope,
    )
    if (!draft) return null
    return {
      recordId: draft.id,
      entityType: 'outreach.draft',
      recordVersion: draft.updatedAt.toISOString(),
      before: { status: draft.status },
      after: { status: 'sent' },
    }
  },
  async handler(rawInput, context) {
    const input = logTouchInputSchema.parse(rawInput)
    requireToolScope(context)
    const runner = createAiApiOperationRunner(context as AiToolExecutionContext)
    const response = await runner.run<{ id?: string; outreachState?: string | null }>({
      method: 'POST',
      path: '/outreach/touches',
      body: input,
    })
    if (!response.success || !response.data?.id) throw new Error(response.error ?? 'Failed to log touch')
    return { touchId: response.data.id, outreachState: response.data.outreachState ?? null, commandName: 'outreach.touch.log' }
  },
})

export const aiTools: AiToolDefinition[] = [listDraftsTool, listTouchesTool, logTouchTool]

export default aiTools
