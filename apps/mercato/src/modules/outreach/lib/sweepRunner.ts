import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import { buildNotificationFromType } from '@open-mercato/core/modules/notifications/lib/notificationBuilder'
import { resolveNotificationService } from '@open-mercato/core/modules/notifications/lib/notificationService'
import {
  FOLLOW_UP_ACTIONS,
  NOTIFICATION_FOLLOW_UP_DUE,
  NOTIFICATION_ON_HOLD,
} from '../data/constants'
import { OutreachTouch } from '../data/entities'
import { emitOutreachEvent } from '../events'
import { notificationTypes } from '../notifications'
import { resolveProspectService, type PeerProspect } from './peers'
import { setProspectOutreachState } from './prospectState'
import { listLatestHolds, listProspectTouches } from './queries'
import { buildSystemCommandContext, executeCommand, type OutreachScope, type Resolver } from './runtime'
import { planProspectSweep, type ProspectSweepPlan } from './sweep'

const logger = createLogger('outreach').child({ component: 'follow-up-sweep' })

const CANDIDATE_PAGE_SIZE = 500
const PROSPECT_BATCH_SIZE = 100

export type SweepSummary = {
  scannedProspects: number
  markedNoReply: number
  followUpDue: number
  onHold: number
  failed: number
}

async function collectCandidateProspectIds(em: EntityManager, scope: OutreachScope): Promise<string[]> {
  const ids = new Set<string>()
  let offset = 0
  for (;;) {
    const touches = await findWithDecryption(
      em,
      OutreachTouch,
      {
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        deletedAt: null,
        action: { $in: [...FOLLOW_UP_ACTIONS] },
        outcome: { $in: ['pending', 'no_reply'] },
      } as FilterQuery<OutreachTouch>,
      { orderBy: { id: 'asc' }, limit: CANDIDATE_PAGE_SIZE, offset },
      scope,
    )
    for (const touch of touches) ids.add(touch.prospectId)
    if (touches.length < CANDIDATE_PAGE_SIZE) break
    offset += CANDIDATE_PAGE_SIZE
  }
  return Array.from(ids)
}

function recipientsFor(prospect: PeerProspect): string[] {
  return Array.from(new Set([prospect.ownerUserId, prospect.operatorUserId].filter((id): id is string => !!id)))
}

async function notify(
  container: Resolver,
  scope: OutreachScope,
  type: typeof NOTIFICATION_FOLLOW_UP_DUE | typeof NOTIFICATION_ON_HOLD,
  prospect: PeerProspect,
  variables: Record<string, string>,
  now: Date,
): Promise<void> {
  const typeDef = notificationTypes.find((entry) => entry.type === type)
  if (!typeDef) return
  const recipients = recipientsFor(prospect)
  if (recipients.length === 0) return
  const service = resolveNotificationService(container)
  const day = now.toISOString().slice(0, 10)
  for (const recipientUserId of recipients) {
    await service.create(
      buildNotificationFromType(typeDef, {
        recipientUserId,
        titleVariables: variables,
        bodyVariables: variables,
        sourceEntityType: 'prospects:prospect',
        sourceEntityId: prospect.id,
        linkHref: `/backend/outreach/prospects/${prospect.id}`,
        groupKey: `${type}:${prospect.id}:${day}`,
      }),
      { tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
  }
}

async function applyPlan(
  container: Resolver,
  scope: OutreachScope,
  prospect: PeerProspect,
  plan: ProspectSweepPlan,
  now: Date,
  summary: SweepSummary,
): Promise<void> {
  const ctx = buildSystemCommandContext(container, scope)
  for (const touchId of plan.markNoReply) {
    await executeCommand(ctx, 'outreach.touch.record_outcome', {
      id: touchId,
      outcome: 'no_reply',
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
    })
    summary.markedNoReply += 1
  }
  const variables = {
    person: prospect.personName ?? '',
    company: prospect.companyName ?? '',
    count: String(plan.unansweredCount),
  }
  if (plan.onHold) {
    await executeCommand(ctx, 'outreach.prospect.hold', {
      prospectId: prospect.id,
      unansweredCount: plan.unansweredCount,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
    })
    summary.onHold += 1
    await notify(container, scope, NOTIFICATION_ON_HOLD, prospect, variables, now)
    return
  }
  if (plan.followUpDue) {
    await setProspectOutreachState(ctx, scope, prospect.id, 'follow_up_due', 'outreach.sweep.follow_up_due')
    await emitOutreachEvent(
      'outreach.prospect.follow_up_due',
      {
        id: prospect.id,
        prospectId: prospect.id,
        ownerUserId: prospect.ownerUserId,
        operatorUserId: prospect.operatorUserId,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
      },
      { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    summary.followUpDue += 1
    await notify(container, scope, NOTIFICATION_FOLLOW_UP_DUE, prospect, variables, now)
  }
}

export async function runFollowUpSweep(
  container: Resolver,
  scope: OutreachScope,
  now: Date = new Date(),
  options: { prospectIds?: string[] } = {},
): Promise<SweepSummary> {
  const summary: SweepSummary = { scannedProspects: 0, markedNoReply: 0, followUpDue: 0, onHold: 0, failed: 0 }
  const prospects = resolveProspectService(container)
  if (!prospects) {
    logger.warn('Prospects service unavailable; follow-up sweep skipped', scope)
    return summary
  }
  const em = (container.resolve('em') as EntityManager).fork()
  const allCandidates = await collectCandidateProspectIds(em, scope)
  const only = options.prospectIds && options.prospectIds.length > 0 ? new Set(options.prospectIds) : null
  const candidateIds = only ? allCandidates.filter((id) => only.has(id)) : allCandidates
  for (let index = 0; index < candidateIds.length; index += PROSPECT_BATCH_SIZE) {
    const batch = candidateIds.slice(index, index + PROSPECT_BATCH_SIZE)
    const batchEm = em.fork()
    const [touches, holds] = await Promise.all([listProspectTouches(batchEm, scope, batch), listLatestHolds(batchEm, scope, batch)])
    for (const prospectId of batch) {
      summary.scannedProspects += 1
      try {
        const prospect = await prospects.getProspect(prospectId, scope)
        if (!prospect) continue
        const hold = holds.get(prospectId) ?? null
        const plan = planProspectSweep({
          touches: touches
            .filter((touch) => touch.prospectId === prospectId)
            .map((touch) => ({
              id: touch.id,
              action: touch.action,
              outcome: touch.outcome,
              occurredAt: new Date(touch.occurredAt),
              followUpDueAt: touch.followUpDueAt ? new Date(touch.followUpDueAt) : null,
            })),
          now,
          currentState: prospect.outreachState,
          lastHeldAt: hold ? new Date(hold.heldAt) : null,
        })
        await applyPlan(container, scope, prospect, plan, now, summary)
      } catch (err) {
        summary.failed += 1
        logger.error('Follow-up sweep failed for a prospect', { prospectId, err })
        reportError(err, { module: 'outreach', code: 'outreach.sweep_failed', attributes: { prospectId } })
      }
    }
  }
  logger.info('Follow-up sweep finished', { ...scope, ...summary, now: now.toISOString() })
  return summary
}
