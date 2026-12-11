import type { EntityManager } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { isCrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import {
  buildFeatureNotificationFromType,
  buildRoleNotificationFromType,
} from '@open-mercato/core/modules/notifications/lib/notificationBuilder'
import { resolveNotificationService } from '@open-mercato/core/modules/notifications/lib/notificationService'
import {
  claimCloseInputSchema,
  claimClosureCheckInputSchema,
  creditNoteActionPayloadSchema,
  goodwillActionPayloadSchema,
  remedyExecuteInputSchema,
  remedyGateInputSchema,
  replacementOrderActionPayloadSchema,
  nordisGoodwillRecordSchema,
  taskActionPayloadSchema,
  type ClaimCloseResult,
  type ClaimClosureCheckResult,
  type RemedyGateResult,
  type RemedyOutcome,
  type TaskProposal,
} from '../data/validators'
import { NORDIS_DEMO_CURRENCY, NORDIS_ROLE_QUALITY_MANAGER } from '../lib/constants'
import { queryFirst, queryRows, readIsoTimestampColumn, readStringColumn } from '../lib/db'
import { evaluateRemedyGate, maxGoodwillDiscountPct } from '../lib/gate/rules'
import { planClaimClosure } from '../lib/claimClosure'
import { isLotAlertActive, listClaimLotNumbers } from '../lib/lotAlerts'
import { writeGoodwillLedger } from '../lib/goodwillLedger'
import {
  NORDIS_GOODWILL_CONFIG_PREFIX,
  buildGoodwillRecord,
  buildRemedyPlan,
  extractCommunicatorActions,
  remedyActionsToExecute,
  resolveTaskDueDate,
} from '../lib/remedies'
import { resolveCommandScope, runNestedCommand, type NordisCommandScope } from '../lib/workflowCommands'
import { findNordisProduct } from '../seed/products'
import {
  NORDIS_GOODWILL_GRANTED_NOTIFICATION,
  NORDIS_TASK_ASSIGNED_NOTIFICATION,
  notificationTypes,
} from '../notifications'

function forkEm(ctx: CommandRuntimeContext): EntityManager {
  return ctx.container.resolve<EntityManager>('em').fork()
}

type ClaimRemedyRow = {
  claimId: string
  claimNumber: string | null
  status: string | null
  orderId: string | null
  customerId: string | null
  currency: string
  updatedAt: string | null
  creditMemoId: string | null
  replacementOrderId: string | null
}

type ClaimLineRow = { id: string; qtyClaimed: number; disposition: string | null; lineStatus: string | null }

async function readClaimRemedyRow(em: EntityManager, scope: NordisCommandScope, claimId: string): Promise<ClaimRemedyRow | null> {
  const row = await queryFirst<Record<string, unknown>>(
    em,
    `select id, claim_number, status, order_id, customer_id, currency_code, updated_at, credit_memo_id, replacement_order_id
       from warranty_claims where id = ? and tenant_id = ? and organization_id = ? and deleted_at is null`,
    [claimId, scope.tenantId, scope.organizationId],
  )
  if (!row) return null
  return {
    claimId,
    claimNumber: readStringColumn(row, 'claim_number'),
    status: readStringColumn(row, 'status'),
    orderId: readStringColumn(row, 'order_id'),
    customerId: readStringColumn(row, 'customer_id'),
    currency: readStringColumn(row, 'currency_code') ?? NORDIS_DEMO_CURRENCY,
    updatedAt: readIsoTimestampColumn(row, 'updated_at'),
    creditMemoId: readStringColumn(row, 'credit_memo_id'),
    replacementOrderId: readStringColumn(row, 'replacement_order_id'),
  }
}

async function readClaimLines(em: EntityManager, scope: NordisCommandScope, claimId: string): Promise<ClaimLineRow[]> {
  const rows = await queryRows<Record<string, unknown>>(
    em,
    `select id, qty_claimed, disposition, line_status from warranty_claim_lines
      where claim_id = ? and tenant_id = ? and organization_id = ? and deleted_at is null order by line_no asc`,
    [claimId, scope.tenantId, scope.organizationId],
  )
  return rows.map((row) => ({
    id: String(row.id),
    qtyClaimed: Number(row.qty_claimed ?? 0) || 0,
    disposition: readStringColumn(row, 'disposition'),
    lineStatus: readStringColumn(row, 'line_status'),
  }))
}

function describeError(error: unknown): string {
  if (isCrudHttpError(error)) {
    const body = error.body as { error?: unknown } | undefined
    if (body && typeof body.error === 'string') return body.error
    return `http_${error.status}`
  }
  if (error instanceof Error) return error.message.replace('[internal] ', '').slice(0, 300)
  return 'unknown_error'
}

async function addClaimComment(ctx: CommandRuntimeContext, claimId: string, body: string): Promise<void> {
  await runNestedCommand(ctx, 'warranty_claims.claim.comment', { claimId, body, visibility: 'internal' })
}

async function findRoleId(em: EntityManager, tenantId: string, roleName: string): Promise<string | null> {
  const row = await queryFirst<Record<string, unknown>>(
    em,
    'select id from roles where tenant_id = ? and name = ? and deleted_at is null limit 1',
    [tenantId, roleName],
  )
  return readStringColumn(row, 'id')
}

export async function notifyRoleTask(
  ctx: CommandRuntimeContext,
  scope: NordisCommandScope,
  task: TaskProposal,
  linkHref: string,
): Promise<string> {
  const em = forkEm(ctx)
  const typeDef = notificationTypes.find((entry) => entry.type === NORDIS_TASK_ASSIGNED_NOTIFICATION)
  const roleName = (await findRoleId(em, scope.tenantId, task.assigneeRole)) ? task.assigneeRole : NORDIS_ROLE_QUALITY_MANAGER
  const roleId = await findRoleId(em, scope.tenantId, roleName)
  if (typeDef && roleId) {
    await resolveNotificationService(ctx.container).createForRole(
      buildRoleNotificationFromType(typeDef, {
        roleId,
        bodyVariables: { title: task.title, dueDate: resolveTaskDueDate(task.dueDate) },
        linkHref,
      }),
      { tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
  }
  return roleName
}

const goodwillGrantCommand: CommandHandler<unknown, RemedyOutcome> = {
  id: 'nordis_demo.goodwill.grant',
  async execute(rawInput, ctx) {
    const input = goodwillActionPayloadSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const em = forkEm(ctx)
    const { translate } = await resolveTranslations()
    const claim = await readClaimRemedyRow(em, scope, input.claimId)
    if (!claim) throw new Error('[internal] Nordis demo claim not found in scope')
    const lines = await readClaimLines(em, scope, input.claimId)
    const quantity = lines.reduce((sum, line) => sum + line.qtyClaimed, 0)
    const product = findNordisProduct(input.goodwill.sku)
    const record = nordisGoodwillRecordSchema.parse(buildGoodwillRecord({
      claimId: input.claimId,
      customerId: claim.customerId,
      sku: input.goodwill.sku,
      discountPct: input.goodwill.discountPct,
      validUntil: input.goodwill.validUntil,
      quantity,
      unitPriceNet: product?.unitPriceNet ?? 0,
      currency: claim.currency,
      grantedAt: new Date(),
    }))
    const note = translate(
      'nordis_demo.remedies.goodwillNote',
      'Goodwill offer: {pct}% discount on {sku} for the next order, valid until {validUntil} (claim {claim}). Estimated order value {value}.',
      {
        pct: record.discountPct,
        sku: record.sku,
        validUntil: record.validUntil,
        claim: claim.claimNumber ?? claim.claimId,
        value: `${record.estimatedOrderValue.toFixed(2)} ${record.currency}`,
      },
    )
    await addClaimComment(ctx, input.claimId, note)
    if (claim.customerId) {
      await runNestedCommand(ctx, 'customers.comments.create', {
        entityId: claim.customerId,
        body: note,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
      })
    }
    await writeGoodwillLedger(em, scope.tenantId, record)
    const typeDef = notificationTypes.find((entry) => entry.type === NORDIS_GOODWILL_GRANTED_NOTIFICATION)
    if (typeDef) {
      await resolveNotificationService(ctx.container).createForFeature(
        buildFeatureNotificationFromType(typeDef, {
          requiredFeature: 'nordis_demo.view',
          bodyVariables: { pct: String(record.discountPct), sku: record.sku },
          sourceEntityType: 'warranty_claims:warranty_claim',
          sourceEntityId: input.claimId,
          linkHref: `/backend/warranty_claims/${input.claimId}`,
        }),
        { tenantId: scope.tenantId, organizationId: scope.organizationId },
      )
    }
    return { kind: 'goodwill', status: 'executed', reason: null, reference: `${NORDIS_GOODWILL_CONFIG_PREFIX}${input.claimId}` }
  },
}

const creditNoteCommand: CommandHandler<unknown, RemedyOutcome> = {
  id: 'nordis_demo.credit_note.create',
  async execute(rawInput, ctx) {
    const input = creditNoteActionPayloadSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const em = forkEm(ctx)
    const { translate } = await resolveTranslations()
    const claim = await readClaimRemedyRow(em, scope, input.claimId)
    if (!claim) throw new Error('[internal] Nordis demo claim not found in scope')
    const amount = `${input.creditNote.amount.amount.toFixed(2)} ${input.creditNote.amount.currency}`
    if (claim.creditMemoId) {
      return { kind: 'credit_note', status: 'skipped', reason: 'credit_memo_already_linked', reference: claim.creditMemoId }
    }
    if (!claim.orderId) {
      await addClaimComment(ctx, input.claimId, translate(
        'nordis_demo.remedies.creditNoteNoOrder',
        'Credit note draft for {amount} approved, but the claim has no source order. Issue it in the ERP (Dynamics stub).',
        { amount },
      ))
      return { kind: 'credit_note', status: 'skipped', reason: 'claim_without_order', reference: null }
    }
    try {
      const result = await runNestedCommand<{ creditMemoId?: string }>(ctx, 'warranty_claims.claim.create_credit_memo', {
        id: input.claimId,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        ...(claim.updatedAt ? { updatedAt: claim.updatedAt } : {}),
      })
      return { kind: 'credit_note', status: 'executed', reason: null, reference: result?.creditMemoId ?? null }
    } catch (error) {
      const reason = describeError(error)
      await addClaimComment(ctx, input.claimId, translate(
        'nordis_demo.remedies.creditNoteDeferred',
        'Credit note draft for {amount} approved. It cannot be issued yet ({reason}); it will be issued once the goods are received and inspected.',
        { amount, reason },
      ))
      return { kind: 'credit_note', status: 'failed', reason, reference: null }
    }
  },
}

const replacementOrderCommand: CommandHandler<unknown, RemedyOutcome> = {
  id: 'nordis_demo.replacement_order.create',
  async execute(rawInput, ctx) {
    const input = replacementOrderActionPayloadSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const em = forkEm(ctx)
    const { translate } = await resolveTranslations()
    const claim = await readClaimRemedyRow(em, scope, input.claimId)
    if (!claim) throw new Error('[internal] Nordis demo claim not found in scope')
    if (claim.replacementOrderId) {
      return { kind: 'replacement', status: 'skipped', reason: 'replacement_already_linked', reference: claim.replacementOrderId }
    }
    const summary = input.replacement.lines.map((line) => `${line.quantity} × ${line.sku}`).join(', ')
    try {
      if (!claim.orderId) throw new Error('[internal] claim_without_order')
      const lines = await readClaimLines(em, scope, input.claimId)
      for (const line of lines) {
        if (line.disposition === 'replace' && line.lineStatus === 'approved') continue
        await runNestedCommand(ctx, 'warranty_claims.claim_line.update', {
          id: line.id,
          claimId: input.claimId,
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
          disposition: 'replace',
          lineStatus: 'approved',
          qtyApproved: line.qtyClaimed,
        })
      }
      const fresh = await readClaimRemedyRow(forkEm(ctx), scope, input.claimId)
      const result = await runNestedCommand<{ replacementOrderId?: string; orderId?: string }>(ctx, 'warranty_claims.claim.create_replacement_order', {
        id: input.claimId,
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        pricing: 'zero',
        ...(fresh?.updatedAt ? { updatedAt: fresh.updatedAt } : {}),
      })
      return { kind: 'replacement', status: 'executed', reason: null, reference: result?.replacementOrderId ?? result?.orderId ?? null }
    } catch (error) {
      const reason = describeError(error)
      await addClaimComment(ctx, input.claimId, translate(
        'nordis_demo.remedies.replacementDeferred',
        'Replacement order ({lines}) approved but not created automatically ({reason}). Create it in the ERP (Dynamics stub).',
        { lines: summary, reason },
      ))
      return { kind: 'replacement', status: 'failed', reason, reference: null }
    }
  },
}

const taskCreateCommand: CommandHandler<unknown, RemedyOutcome> = {
  id: 'nordis_demo.task.create',
  async execute(rawInput, ctx) {
    const input = taskActionPayloadSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const { translate } = await resolveTranslations()
    const roleName = await notifyRoleTask(ctx, scope, input.task, `/backend/warranty_claims/${input.claimId}`)
    await addClaimComment(ctx, input.claimId, translate(
      'nordis_demo.remedies.taskNote',
      'Task for {role}: {title} (due {dueDate}). {description}',
      { role: roleName, title: input.task.title, dueDate: resolveTaskDueDate(input.task.dueDate), description: input.task.description },
    ))
    return { kind: 'task', status: 'executed', reason: null, reference: roleName }
  },
}

const remedyGateCommand: CommandHandler<unknown, RemedyGateResult> = {
  id: 'nordis_demo.remedy.gate',
  async execute(rawInput, ctx) {
    const input = remedyGateInputSchema.parse(rawInput)
    const actions = extractCommunicatorActions(input.proposalPayload, input.claimId)
    const plan = buildRemedyPlan(actions)
    const gate = evaluateRemedyGate({
      goodwillDiscountPct: maxGoodwillDiscountPct(plan.goodwill ? [plan.goodwill.discountPct] : []),
      hasCreditNote: plan.creditNote !== null,
      remedyAlreadyApprovedByQualityManager: input.decisionRoute === 'quality_manager',
    })
    return { route: gate.route, fired: gate.fired, plan }
  },
}

async function readWorkflowRemedyApproval(em: EntityManager, scope: NordisCommandScope, workflowInstanceId: string): Promise<string | null> {
  const row = await queryFirst<Record<string, unknown>>(
    em,
    `select context ->> 'remedyApproval' as remedy_approval from workflow_instances
      where id = ? and tenant_id = ? and organization_id = ? and deleted_at is null`,
    [workflowInstanceId, scope.tenantId, scope.organizationId],
  )
  return readStringColumn(row, 'remedy_approval')
}

const remedyExecuteCommand: CommandHandler<unknown, { claimId: string; outcomes: RemedyOutcome[] }> = {
  id: 'nordis_demo.remedy.execute',
  async execute(rawInput, ctx) {
    const input = remedyExecuteInputSchema.parse(rawInput)
    const remedyApproval = input.remedyApproval ?? (input.workflowInstanceId
      ? await readWorkflowRemedyApproval(forkEm(ctx), resolveCommandScope(ctx), input.workflowInstanceId)
      : null)
    if (remedyApproval === 'reject') return { claimId: input.claimId, outcomes: [] }
    const actions = remedyActionsToExecute(extractCommunicatorActions(input.proposalPayload, input.claimId))
    const outcomes: RemedyOutcome[] = []
    for (const action of actions) {
      outcomes.push(await runNestedCommand<RemedyOutcome>(ctx, action.type, action.payload))
    }
    return { claimId: input.claimId, outcomes }
  },
}

const closureCheckCommand: CommandHandler<unknown, ClaimClosureCheckResult> = {
  id: 'nordis_demo.claim.closure_check',
  async execute(rawInput, ctx) {
    const input = claimClosureCheckInputSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const em = forkEm(ctx)
    for (const lotNumber of await listClaimLotNumbers(em, scope.tenantId, input.claimId)) {
      const alert = await isLotAlertActive(em, scope.tenantId, lotNumber)
      if (alert) return { hold: true, lotNumber: alert.lotNumber, alertId: alert.alertId }
    }
    return { hold: false, lotNumber: null, alertId: null }
  },
}

async function updateLine(ctx: CommandRuntimeContext, scope: NordisCommandScope, claimId: string, lineId: string, patch: Record<string, unknown>): Promise<void> {
  await runNestedCommand(ctx, 'warranty_claims.claim_line.update', {
    id: lineId,
    claimId,
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    ...patch,
  })
}

const claimCloseCommand: CommandHandler<unknown, ClaimCloseResult> = {
  id: 'nordis_demo.claim.close',
  async execute(rawInput, ctx) {
    const input = claimCloseInputSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const { translate } = await resolveTranslations()
    const claim = await readClaimRemedyRow(forkEm(ctx), scope, input.claimId)
    if (!claim) throw new Error('[internal] Nordis demo claim not found in scope')
    const plan = planClaimClosure(claim)
    if (plan.kind === 'already_closed') return { claimId: input.claimId, closed: true, status: claim.status, reason: null }
    if (plan.kind === 'keep_open') return { claimId: input.claimId, closed: false, status: claim.status, reason: plan.reason }
    try {
      const lines = await readClaimLines(forkEm(ctx), scope, input.claimId)
      if (plan.kind === 'resolve_and_close') {
        for (const line of lines) {
          if (line.lineStatus === 'pending') {
            await updateLine(ctx, scope, input.claimId, line.id, {
              lineStatus: 'approved',
              disposition: line.disposition ?? plan.disposition,
              qtyApproved: line.qtyClaimed,
            })
          }
          if (line.lineStatus === 'pending' || line.lineStatus === 'approved') {
            await updateLine(ctx, scope, input.claimId, line.id, { lineStatus: 'resolved' })
          }
        }
        await runNestedCommand(ctx, 'warranty_claims.claim.transition', {
          id: input.claimId,
          toStatus: 'resolved',
          resolutionSummary: plan.disposition === 'replace'
            ? translate('nordis_demo.closure.resolvedReplacement', 'Resolved: replacement goods shipped to the customer.')
            : translate('nordis_demo.closure.resolvedCredit', 'Resolved: credit note issued to the customer.'),
        })
      }
      await runNestedCommand(ctx, 'warranty_claims.claim.transition', { id: input.claimId, toStatus: 'closed' })
      await addClaimComment(ctx, input.claimId, translate(
        'nordis_demo.closure.closed',
        'Claim handling finished: the customer reply was sent and the remedies were executed. The claim is closed.',
      ))
      return { claimId: input.claimId, closed: true, status: 'closed', reason: null }
    } catch (error) {
      const reason = describeError(error)
      await addClaimComment(ctx, input.claimId, translate(
        'nordis_demo.closure.deferred',
        'Claim handling finished, but the claim could not be closed automatically ({reason}). Close it manually.',
        { reason },
      ))
      return { claimId: input.claimId, closed: false, status: claim.status, reason }
    }
  },
}

registerCommand(goodwillGrantCommand)
registerCommand(creditNoteCommand)
registerCommand(replacementOrderCommand)
registerCommand(taskCreateCommand)
registerCommand(remedyGateCommand)
registerCommand(remedyExecuteCommand)
registerCommand(closureCheckCommand)
registerCommand(claimCloseCommand)
