import type { EntityManager } from '@mikro-orm/postgresql'
import type { MatchContext } from '../data/validators'
import { matchHook, type HookMatch, type MatcherHook } from './hookMatcher'
import {
  loadHook,
  loadLiveHooks,
  loadStrategy,
  loadVersion,
  type LiveHookScope,
  type PlaybookScope,
} from './repository'
import {
  serializeHook,
  serializeStrategy,
  serializeVersion,
  type SerializedHook,
  type SerializedStrategy,
  type SerializedStrategyVersion,
} from './serialization'

export const BIZDEV_PLAYBOOK_SERVICE = 'bizdevPlaybookService'
export const BIZDEV_HOOK_MATCHER = 'bizdevHookMatcher'

export type BizdevPlaybookService = {
  getStrategy(scope: PlaybookScope, strategyId: string): Promise<SerializedStrategy | null>
  getCurrentVersion(scope: PlaybookScope, strategyId: string): Promise<SerializedStrategyVersion | null>
  getVersion(scope: PlaybookScope, versionId: string): Promise<SerializedStrategyVersion | null>
  listLiveHooks(scope: PlaybookScope, filter?: LiveHookScope): Promise<SerializedHook[]>
  getHook(scope: PlaybookScope, hookId: string): Promise<SerializedHook | null>
}

export type BizdevHookMatcher = {
  match(input: { scope: PlaybookScope; strategyId: string | null; context: MatchContext; now?: Date }): Promise<HookMatch>
}

export function createBizdevPlaybookService(getEm: () => EntityManager): BizdevPlaybookService {
  return {
    async getStrategy(scope, strategyId) {
      const strategy = await loadStrategy(getEm().fork(), scope, strategyId)
      return strategy ? serializeStrategy(strategy) : null
    },
    async getCurrentVersion(scope, strategyId) {
      const em = getEm().fork()
      const strategy = await loadStrategy(em, scope, strategyId)
      if (!strategy?.currentVersionId) return null
      const version = await loadVersion(em, scope, strategy.currentVersionId)
      return version ? serializeVersion(version) : null
    },
    async getVersion(scope, versionId) {
      const version = await loadVersion(getEm().fork(), scope, versionId)
      return version ? serializeVersion(version) : null
    },
    async listLiveHooks(scope, filter) {
      const hooks = await loadLiveHooks(getEm().fork(), scope, filter)
      return hooks.map((hook) => serializeHook(hook))
    },
    async getHook(scope, hookId) {
      const hook = await loadHook(getEm().fork(), scope, hookId)
      return hook ? serializeHook(hook) : null
    },
  }
}

export function toMatcherHook(hook: SerializedHook): MatcherHook {
  return {
    id: hook.id,
    title: hook.title,
    strategyId: hook.strategyId,
    status: hook.status,
    channels: hook.channels,
    priority: hook.priority,
    updatedAt: hook.updatedAt ?? new Date(0).toISOString(),
    useWhen: hook.useWhen,
    dontUseWhen: hook.dontUseWhen,
  }
}

export function createBizdevHookMatcher(service: BizdevPlaybookService): BizdevHookMatcher {
  return {
    async match({ scope, strategyId, context, now }) {
      const hooks = await service.listLiveHooks(scope, { strategyId: strategyId ?? null, includeGlobal: true })
      return matchHook(hooks.map((hook) => toMatcherHook(hook)), context, { strategyId, now })
    },
  }
}
