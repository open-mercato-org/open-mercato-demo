import type { EntityManager } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import { buildFeatureNotificationFromType } from '@open-mercato/core/modules/notifications/lib/notificationBuilder'
import { resolveNotificationService } from '@open-mercato/core/modules/notifications/lib/notificationService'
import { sendSignal } from '@open-mercato/core/modules/workflows/lib/signal-handler'
import {
  lotAlertBlockNowInputSchema,
  lotAlertExecuteInputSchema,
  lotAlertStartInputSchema,
  type LotAlertDecisionKey,
  type SelenaLotAlertRecord,
} from '../data/validators'
import { SELENA_CLAIM_WORKFLOW_IDS } from '../lib/constants'
import { queryRows, readStringColumn } from '../lib/db'
import { normalizeLotNumber } from '../lib/cluster'
import { SELENA_AWAIT_QA_STEP_ID, SELENA_LOT_ALERT_SIGNAL } from '../lib/lotAlertSignals'
import { findLotAlertById, readLotAlert, updateLotAlert } from '../lib/lotAlerts'
import { resolveCommandScope, runNestedCommand, type SelenaCommandScope } from '../lib/workflowCommands'
import { emitSelenaDemoEvent } from '../events'
import { SELENA_LOT_ALERT_NOTIFICATION, notificationTypes } from '../notifications'
import { notifyRoleTask } from './remedies'
import { resolveTaskDueDate } from '../lib/remedies'

const logger = createLogger('selena_demo').child({ component: 'lot-alert' })


function forkEm(ctx: CommandRuntimeContext): EntityManager {
  return ctx.container.resolve<EntityManager>('em').fork()
}

export function withOrganization(ctx: CommandRuntimeContext, tenantId: string, organizationId: string): CommandRuntimeContext {
  return {
    ...ctx,
    selectedOrganizationId: organizationId,
    organizationIds: [organizationId],
    organizationScope: { selectedId: organizationId, filterIds: [organizationId], allowedIds: [organizationId], tenantId },
  }
}

type AlertClaimRow = { claimId: string; organizationId: string }

async function readAlertClaims(em: EntityManager, tenantId: string, claimIds: readonly string[]): Promise<AlertClaimRow[]> {
  if (claimIds.length === 0) return []
  const rows = await queryRows<Record<string, unknown>>(
    em,
    `select id, organization_id from warranty_claims where tenant_id = ? and id in (${claimIds.map(() => '?').join(', ')}) and deleted_at is null`,
    [tenantId, ...claimIds],
  )
  return rows.map((row) => ({ claimId: String(row.id), organizationId: String(row.organization_id) }))
}

async function blockLotEverywhere(
  ctx: CommandRuntimeContext,
  scope: SelenaCommandScope,
  lotNumber: string,
  reason: string,
): Promise<number> {
  const rows = await queryRows<Record<string, unknown>>(
    forkEm(ctx),
    `select id, organization_id, status from wms_inventory_lots
      where tenant_id = ? and upper(trim(lot_number)) = ? and deleted_at is null`,
    [scope.tenantId, normalizeLotNumber(lotNumber)],
  )
  let blocked = 0
  for (const row of rows) {
    const organizationId = String(row.organization_id)
    if (readStringColumn(row, 'status') === 'hold') continue
    await runNestedCommand(withOrganization(ctx, scope.tenantId, organizationId), 'wms.lots.update', {
      id: String(row.id),
      tenantId: scope.tenantId,
      organizationId,
      status: 'hold',
      notes: reason.slice(0, 500),
    })
    blocked += 1
  }
  return blocked
}

async function commentOnClaims(ctx: CommandRuntimeContext, tenantId: string, claims: readonly AlertClaimRow[], body: string): Promise<void> {
  for (const claim of claims) {
    await runNestedCommand(withOrganization(ctx, tenantId, claim.organizationId), 'warranty_claims.claim.comment', {
      claimId: claim.claimId,
      body,
      visibility: 'internal',
    })
  }
}

export async function releaseHeldClaims(
  ctx: CommandRuntimeContext,
  tenantId: string,
  claimIds: readonly string[],
  payload: Record<string, unknown>,
): Promise<number> {
  if (claimIds.length === 0) return 0
  const em = forkEm(ctx)
  const rows = await queryRows<Record<string, unknown>>(
    em,
    `select id, organization_id from workflow_instances
      where tenant_id = ? and workflow_id in (${SELENA_CLAIM_WORKFLOW_IDS.map(() => '?').join(', ')})
        and status = 'PAUSED' and current_step_id = ? and deleted_at is null
        and context ->> 'claimId' in (${claimIds.map(() => '?').join(', ')})`,
    [tenantId, ...SELENA_CLAIM_WORKFLOW_IDS, SELENA_AWAIT_QA_STEP_ID, ...claimIds],
  )
  let released = 0
  for (const row of rows) {
    try {
      await sendSignal(forkEm(ctx), ctx.container, {
        instanceId: String(row.id),
        signalName: SELENA_LOT_ALERT_SIGNAL,
        payload,
        userId: ctx.auth?.sub ?? undefined,
        tenantId,
        organizationId: String(row.organization_id),
      })
      released += 1
    } catch (error) {
      reportError(error, { module: 'selena_demo', code: 'selena_demo.lot_alert_release_failed', logger })
    }
  }
  return released
}

const lotAlertStartCommand: CommandHandler<unknown, { alertId: string; lotNumber: string; claimIds: string[]; countries: string[]; claimCount: number }> = {
  id: 'selena_demo.lot_alert.start',
  async execute(rawInput, ctx) {
    const input = lotAlertStartInputSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const record = await updateLotAlert(forkEm(ctx), scope.tenantId, input.lotNumber, (current) => ({
      ...current,
      workflowInstanceId: input.workflowInstanceId,
    }))
    if (!record) throw new Error('[internal] Lot quality alert not found')
    await emitSelenaDemoEvent(
      'selena_demo.lot_alert.updated',
      { alertId: record.alertId, lotNumber: record.lotNumber, tenantId: scope.tenantId, organizationId: scope.organizationId },
      { tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    return {
      alertId: record.alertId,
      lotNumber: record.lotNumber,
      claimIds: record.claimIds,
      countries: record.countries,
      claimCount: record.claimIds.length,
    }
  },
}

type LotAlertExecuteResult = {
  alertId: string
  decisions: Record<LotAlertDecisionKey, 'approve' | 'reject'>
  lotsBlocked: number
  claimsReleased: number
}

const lotAlertExecuteCommand: CommandHandler<unknown, LotAlertExecuteResult> = {
  id: 'selena_demo.lot_alert.execute',
  async execute(rawInput, ctx) {
    const input = lotAlertExecuteInputSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const em = forkEm(ctx)
    const { translate } = await resolveTranslations()
    const decisions: Record<LotAlertDecisionKey, 'approve' | 'reject'> = {
      lotBlock: input.lotBlock,
      qualitySummary: input.qualitySummary,
      labTask: input.labTask,
    }
    const current = await readLotAlert(em, scope.tenantId, input.lotNumber)
    const claims = await readAlertClaims(em, scope.tenantId, current?.claimIds ?? [])
    let lotsBlocked = 0
    if (decisions.lotBlock === 'approve') {
      lotsBlocked = await blockLotEverywhere(ctx, scope, input.lotNumber, input.actions.lotBlock.reason)
      await commentOnClaims(ctx, scope.tenantId, claims, translate(
        'selena_demo.lotAlert.comments.blocked',
        'Lot {lot} was put on hold in every warehouse after the quality manager approved the lot quality alert.',
        { lot: input.lotNumber },
      ))
    }
    if (decisions.qualitySummary === 'approve') {
      const summary = input.actions.qualitySummary
      await commentOnClaims(ctx, scope.tenantId, claims, [
        `${summary.titlePl}`,
        '',
        summary.summaryPl,
        '',
        `[EN] ${summary.titleEn}`,
        '',
        summary.summaryEn,
      ].join('\n'))
    }
    if (decisions.labTask === 'approve') {
      const roleName = await notifyRoleTask(ctx, scope, input.actions.labTask, `/backend/selena-demo/lot-alerts/${input.alertId}`)
      await commentOnClaims(ctx, scope.tenantId, claims, translate(
        'selena_demo.remedies.taskNote',
        'Task for {role}: {title} (due {dueDate}). {description}',
        {
          role: roleName,
          title: input.actions.labTask.title,
          dueDate: resolveTaskDueDate(input.actions.labTask.dueDate),
          description: input.actions.labTask.description,
        },
      ))
    }
    const decided = await updateLotAlert(em, scope.tenantId, input.lotNumber, (record): SelenaLotAlertRecord => ({
      ...record,
      status: 'decided',
      decidedAt: new Date().toISOString(),
      decisions,
      decidedBy: ctx.auth?.sub ?? null,
    }))
    const typeDef = notificationTypes.find((entry) => entry.type === SELENA_LOT_ALERT_NOTIFICATION)
    if (typeDef) {
      await resolveNotificationService(ctx.container).createForFeature(
        buildFeatureNotificationFromType(typeDef, {
          requiredFeature: 'selena_demo.view',
          bodyVariables: { lot: input.lotNumber },
          linkHref: `/backend/selena-demo/lot-alerts/${input.alertId}`,
        }),
        { tenantId: scope.tenantId, organizationId: scope.organizationId },
      )
    }
    const claimsReleased = await releaseHeldClaims(ctx, scope.tenantId, decided?.claimIds ?? [], {
      lotAlertDecision: { alertId: input.alertId, ...decisions },
    })
    await emitSelenaDemoEvent(
      'selena_demo.lot_alert.updated',
      { alertId: input.alertId, lotNumber: input.lotNumber, tenantId: scope.tenantId, organizationId: scope.organizationId },
      { tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    return { alertId: input.alertId, decisions, lotsBlocked, claimsReleased }
  },
}

type LotAlertBlockNowResult = { alertId: string; lotNumber: string; lotsBlocked: number }

const lotAlertBlockNowCommand: CommandHandler<unknown, LotAlertBlockNowResult> = {
  id: 'selena_demo.lot_alert.block_now',
  async execute(rawInput, ctx) {
    const input = lotAlertBlockNowInputSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const em = forkEm(ctx)
    const { translate } = await resolveTranslations()
    const alert = await findLotAlertById(em, scope.tenantId, input.alertId)
    if (!alert) throw new Error('[internal] lot alert not found')
    const reason = input.reason?.trim() || translate(
      'selena_demo.lotAlert.block.defaultReason',
      'Immediate hold while lot alert {lot} waits for the quality decision.',
      { lot: alert.lotNumber },
    )
    const lotsBlocked = await blockLotEverywhere(ctx, scope, alert.lotNumber, reason)
    if (lotsBlocked > 0) {
      const claims = await readAlertClaims(em, scope.tenantId, alert.claimIds)
      await commentOnClaims(ctx, scope.tenantId, claims, translate(
        'selena_demo.lotAlert.comments.blockedNow',
        'Lot {lot} was put on hold in every warehouse right away, before the quality decision. Reason: {reason}',
        { lot: alert.lotNumber, reason },
      ))
    }
    await emitSelenaDemoEvent(
      'selena_demo.lot_alert.updated',
      { alertId: input.alertId, lotNumber: alert.lotNumber, tenantId: scope.tenantId, organizationId: scope.organizationId },
      { tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    return { alertId: input.alertId, lotNumber: alert.lotNumber, lotsBlocked }
  },
}

registerCommand(lotAlertStartCommand)
registerCommand(lotAlertBlockNowCommand)
registerCommand(lotAlertExecuteCommand)
