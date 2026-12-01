import { createHash } from 'node:crypto'
import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { FOLLOW_UP_SWEEP_CRON, FOLLOW_UP_SWEEP_QUEUE } from './data/constants'

const logger = createLogger('outreach').child({ component: 'setup' })

export const OUTREACH_ALL_FEATURES = [
  'outreach.view',
  'outreach.drafts.create',
  'outreach.drafts.manage',
  'outreach.drafts.approve',
  'outreach.touches.log',
  'outreach.prospects.resume',
] as const

export const OUTREACH_AGENT_FEATURES = ['outreach.view', 'outreach.drafts.create'] as const

type SchedulerServiceLike = {
  register: (registration: {
    id: string
    name: string
    description?: string
    scopeType: 'system' | 'organization' | 'tenant'
    organizationId?: string
    tenantId?: string
    scheduleType: 'cron' | 'interval'
    scheduleValue: string
    timezone?: string
    targetType: 'queue' | 'command'
    targetQueue?: string
    targetPayload?: unknown
    sourceType?: 'user' | 'module'
    sourceModule?: string
    isEnabled?: boolean
  }) => Promise<void>
}

function stableScheduleId(organizationId: string): string {
  const hex = createHash('sha256').update(`outreach:follow-up-sweep:${organizationId}`).digest('hex')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`
}

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['outreach.*'],
    admin: ['outreach.*'],
    employee: ['outreach.view'],
    bizdev_manager: [...OUTREACH_ALL_FEATURES],
    bizdev_owner: [...OUTREACH_ALL_FEATURES],
    bizdev_operator: [...OUTREACH_ALL_FEATURES],
  },

  async seedDefaults({ tenantId, organizationId, container }) {
    const cradle = container as { hasRegistration?: (name: string) => boolean }
    if (typeof cradle.hasRegistration !== 'function' || !cradle.hasRegistration('schedulerService')) return
    const schedulerService = container.resolve('schedulerService') as SchedulerServiceLike
    try {
      await schedulerService.register({
        id: stableScheduleId(organizationId),
        name: 'Outreach follow-up sweep',
        description: 'Daily at 07:00: marks follow-ups due after 10 days without a reply and puts prospects on hold after 3 unanswered messages.',
        scopeType: 'organization',
        organizationId,
        tenantId,
        scheduleType: 'cron',
        scheduleValue: FOLLOW_UP_SWEEP_CRON,
        timezone: 'UTC',
        targetType: 'queue',
        targetQueue: FOLLOW_UP_SWEEP_QUEUE,
        targetPayload: { scope: { tenantId, organizationId } },
        sourceType: 'module',
        sourceModule: 'outreach',
        isEnabled: true,
      })
    } catch (error) {
      logger.warn('Failed to register the follow-up sweep schedule', {
        error: error instanceof Error ? error.message : error,
      })
    }
  },
}

export default setup
