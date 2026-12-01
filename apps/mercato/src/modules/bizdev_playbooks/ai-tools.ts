import { z } from 'zod'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { defineAiTool } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/ai-tool-definition'
import type { AiToolDefinition, McpToolContext } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/types'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { BizdevHook, BizdevStrategy } from './data/entities'
import { hookStatusSchema, strategyStatusSchema } from './data/validators'
import { loadHook, loadStrategy, loadVersion, type PlaybookScope } from './lib/repository'
import {
  serializeHook,
  serializeStrategy,
  serializeVersion,
  type SerializedHook,
  type SerializedStrategy,
  type SerializedStrategyVersion,
} from './lib/serialization'

const MAX_LIST_LIMIT = 50

export function requireToolScope(context: Pick<McpToolContext, 'tenantId' | 'organizationId'>): PlaybookScope {
  const tenantId = typeof context.tenantId === 'string' ? context.tenantId.trim() : ''
  const organizationId = typeof context.organizationId === 'string' ? context.organizationId.trim() : ''
  if (!tenantId || !organizationId) {
    throw new Error('[internal] bizdev_playbooks AI tools require a tenant- and organization-scoped context')
  }
  return { tenantId, organizationId }
}

function resolveEm(context: McpToolContext): EntityManager {
  return context.container.resolve<EntityManager>('em').fork()
}

export const listStrategiesInputSchema = z.object({
  status: strategyStatusSchema.optional().describe('Filter by strategy status (active or archived); defaults to active'),
  limit: z.number().int().min(1).max(MAX_LIST_LIMIT).optional().describe('Maximum results (1-50, default 20)'),
})

export const getStrategyInputSchema = z.object({
  strategyId: z.string().uuid().describe('Strategy id'),
  versionId: z.string().uuid().optional().describe('Specific version id; omit for the current published version'),
})

export const listHooksInputSchema = z.object({
  status: hookStatusSchema.optional().describe('Filter by hook status (draft, live, retired); defaults to live'),
  strategyId: z.string().uuid().optional().describe('Only hooks for this strategy plus global hooks'),
  limit: z.number().int().min(1).max(MAX_LIST_LIMIT).optional().describe('Maximum results (1-50, default 20)'),
})

export const getHookInputSchema = z.object({
  hookId: z.string().uuid().describe('Hook id'),
})

type StrategySummary = Pick<SerializedStrategy, 'id' | 'name' | 'description' | 'status' | 'currentVersionId' | 'managerUserId'>
type HookSummary = Pick<SerializedHook, 'id' | 'title' | 'status' | 'strategyId' | 'channels' | 'priority' | 'publishedCaseUrl'>

export type GetStrategyResult =
  | { found: true; strategy: SerializedStrategy; version: SerializedStrategyVersion | null }
  | { found: false; strategyId: string }

export type GetHookResult = { found: true; hook: SerializedHook } | { found: false; hookId: string }

const listStrategiesTool: AiToolDefinition = defineAiTool<unknown, { items: StrategySummary[] }>({
  name: 'bizdev_playbooks.list_strategies',
  displayName: 'BizDev playbooks — list strategies',
  description: 'List BizDev targeting strategies with their status and current published version id.',
  tags: ['read', 'bizdev_playbooks'],
  isMutation: false,
  requiredFeatures: ['bizdev_playbooks.strategies.view'],
  inputSchema: listStrategiesInputSchema,
  async handler(input, context) {
    const scope = requireToolScope(context)
    const parsed = listStrategiesInputSchema.parse(input)
    const rows = await findWithDecryption(
      resolveEm(context),
      BizdevStrategy,
      { tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null, status: parsed.status ?? 'active' },
      { orderBy: { updatedAt: 'desc' }, limit: parsed.limit ?? 20 },
      scope,
    )
    return {
      items: rows.map((row) => {
        const strategy = serializeStrategy(row)
        return {
          id: strategy.id,
          name: strategy.name,
          description: strategy.description,
          status: strategy.status,
          currentVersionId: strategy.currentVersionId,
          managerUserId: strategy.managerUserId,
        }
      }),
    }
  },
})

const getStrategyTool: AiToolDefinition = defineAiTool<unknown, GetStrategyResult>({
  name: 'bizdev_playbooks.get_strategy',
  displayName: 'BizDev playbooks — get strategy',
  description:
    'Return a strategy and one of its versions (the current published version by default): segment, industries, size range, geographies, target seats, dated triggers, score weights, band thresholds and confidence threshold.',
  tags: ['read', 'bizdev_playbooks'],
  isMutation: false,
  requiredFeatures: ['bizdev_playbooks.strategies.view'],
  inputSchema: getStrategyInputSchema,
  async handler(input, context) {
    const scope = requireToolScope(context)
    const parsed = getStrategyInputSchema.parse(input)
    const em = resolveEm(context)
    const strategy = await loadStrategy(em, scope, parsed.strategyId)
    if (!strategy) return { found: false, strategyId: parsed.strategyId }
    const versionId = parsed.versionId ?? strategy.currentVersionId ?? null
    const version = versionId ? await loadVersion(em, scope, versionId) : null
    const ownVersion = version && version.strategyId === strategy.id ? version : null
    return {
      found: true,
      strategy: serializeStrategy(strategy),
      version: ownVersion ? serializeVersion(ownVersion) : null,
    }
  },
})

const listHooksTool: AiToolDefinition = defineAiTool<unknown, { items: HookSummary[] }>({
  name: 'bizdev_playbooks.list_hooks',
  displayName: 'BizDev playbooks — list hooks',
  description:
    'List hooks from the hook library (Live by default). Only Live hooks may be used in a message; use the hook matcher result to pick one for a prospect.',
  tags: ['read', 'bizdev_playbooks'],
  isMutation: false,
  requiredFeatures: ['bizdev_playbooks.hooks.view'],
  inputSchema: listHooksInputSchema,
  async handler(input, context) {
    const scope = requireToolScope(context)
    const parsed = listHooksInputSchema.parse(input)
    const where: FilterQuery<BizdevHook> = {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      deletedAt: null,
      status: parsed.status ?? 'live',
      ...(parsed.strategyId ? { $or: [{ strategyId: parsed.strategyId }, { strategyId: null }] } : {}),
    }
    const rows = await findWithDecryption(
      resolveEm(context),
      BizdevHook,
      where,
      { orderBy: { priority: 'desc', updatedAt: 'desc' }, limit: parsed.limit ?? 20 },
      scope,
    )
    return {
      items: rows.map((row) => {
        const hook = serializeHook(row)
        return {
          id: hook.id,
          title: hook.title,
          status: hook.status,
          strategyId: hook.strategyId,
          channels: hook.channels,
          priority: hook.priority,
          publishedCaseUrl: hook.publishedCaseUrl,
        }
      }),
    }
  },
})

const getHookTool: AiToolDefinition = defineAiTool<unknown, GetHookResult>({
  name: 'bizdev_playbooks.get_hook',
  displayName: 'BizDev playbooks — get hook',
  description:
    'Return one hook: case summary, published case URL, labelled published figures, message template, allowed channels, use-when / dont-use-when rules, priority and status.',
  tags: ['read', 'bizdev_playbooks'],
  isMutation: false,
  requiredFeatures: ['bizdev_playbooks.hooks.view'],
  inputSchema: getHookInputSchema,
  async handler(input, context) {
    const scope = requireToolScope(context)
    const parsed = getHookInputSchema.parse(input)
    const hook = await loadHook(resolveEm(context), scope, parsed.hookId)
    return hook ? { found: true, hook: serializeHook(hook) } : { found: false, hookId: parsed.hookId }
  },
})

export const aiTools: AiToolDefinition[] = [listStrategiesTool, getStrategyTool, listHooksTool, getHookTool]

export default aiTools
