import type { EntityManager } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { buildFeatureNotificationFromType } from '@open-mercato/core/modules/notifications/lib/notificationBuilder'
import { resolveNotificationService } from '@open-mercato/core/modules/notifications/lib/notificationService'
import {
  claimApplyDispositionInputSchema,
  claimStartReviewInputSchema,
  customerReplyRecordCommandInputSchema,
  gateBlockInputSchema,
  gateEvaluateInputSchema,
  gatePrepareInputSchema,
  type GatePrepareResult,
  type GateSummary,
} from '../data/validators'
import { readCustomerSegment } from '../lib/claimData'
import { readSelenaDemoSettings } from '../lib/settings'
import { isLotAlertActive, listClaimLotNumbers } from '../lib/lotAlerts'
import {
  applyDisposition,
  buildBlockResult,
  buildPrepareResult,
  ensureClaimInReview,
  evaluateGateForWorkflow,
  extractReplyFromProposalPayload,
  findBlockedIntegrityRuleIds,
  readClaimProcessSubject,
  readClaimStatus,
  recordCustomerReply,
  resolveCommandScope,
  type ClaimProcessSubject,
  type SelenaNotifier,
} from '../lib/workflowCommands'
import { SELENA_REPLY_RECORDED_NOTIFICATION, notificationTypes } from '../notifications'

function forkEm(ctx: CommandRuntimeContext): EntityManager {
  return ctx.container.resolve<EntityManager>('em').fork()
}

const notifyReplyRecorded: SelenaNotifier = async ({ container, scope, claimId, language }) => {
  const typeDef = notificationTypes.find((entry) => entry.type === SELENA_REPLY_RECORDED_NOTIFICATION)
  if (!typeDef) return
  const service = resolveNotificationService(container)
  await service.createForFeature(
    buildFeatureNotificationFromType(typeDef, {
      requiredFeature: 'selena_demo.view',
      bodyVariables: { language: language.toUpperCase() },
      sourceEntityType: 'warranty_claims:warranty_claim',
      sourceEntityId: claimId,
      linkHref: `/backend/warranty_claims/${claimId}`,
    }),
    { tenantId: scope.tenantId, organizationId: scope.organizationId },
  )
}

const startReviewCommand: CommandHandler<unknown, { claimId: string; status: string; subject: ClaimProcessSubject | null }> = {
  id: 'selena_demo.claim.start_review',
  async execute(rawInput, ctx) {
    const input = claimStartReviewInputSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const status = await ensureClaimInReview(ctx, forkEm(ctx), scope, input.claimId)
    const subject = await readClaimProcessSubject(forkEm(ctx), scope, input.claimId)
    return { claimId: input.claimId, status, subject }
  },
}

const gatePrepareCommand: CommandHandler<unknown, GatePrepareResult> = {
  id: 'selena_demo.gate.prepare',
  async execute(rawInput, ctx) {
    const input = gatePrepareInputSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const em = forkEm(ctx)
    const claim = await readClaimStatus(em, scope, input.claimId)
    const customerSegment = await readCustomerSegment(em, scope.tenantId, claim?.customerId ?? null)
    const settings = await readSelenaDemoSettings(ctx.container, scope.tenantId)
    let lotAlertActive = false
    for (const lotNumber of await listClaimLotNumbers(em, scope.tenantId, input.claimId)) {
      if (await isLotAlertActive(em, scope.tenantId, lotNumber)) lotAlertActive = true
    }
    return buildPrepareResult({
      customerSegment,
      forceWrongProposal: settings.forceWrongProposal,
      lotAlertActive,
      evidence: input.evidence,
    })
  },
}

const gateEvaluateCommand: CommandHandler<unknown, GateSummary> = {
  id: 'selena_demo.gate.evaluate',
  async execute(rawInput, ctx) {
    const input = gateEvaluateInputSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const settings = await readSelenaDemoSettings(ctx.container, scope.tenantId)
    return evaluateGateForWorkflow({
      evidence: input.evidence,
      decision: input.decision,
      customerSegment: input.customerSegment ?? null,
      lotAlertActive: input.lotAlertActive ?? false,
      autoExecute: settings.autoExecute,
    })
  },
}

const gateRecordBlockCommand: CommandHandler<unknown, GatePrepareResult> = {
  id: 'selena_demo.gate.record_block',
  async execute(rawInput, ctx) {
    const input = gateBlockInputSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const blocked = await findBlockedIntegrityRuleIds(forkEm(ctx), scope, input.workflowInstanceId)
    return buildBlockResult({
      blockedIntegrityRuleIds: blocked,
      previousAttempt: input.attempt,
      customerSegment: input.customerSegment ?? null,
      lotAlertActive: input.lotAlertActive ?? false,
      temperatureAssessment: input.temperatureAssessment ?? 'unknown',
    })
  },
}

const applyDispositionCommand: CommandHandler<unknown, { claimId: string; proposedStatus: string; status: string }> = {
  id: 'selena_demo.claim.apply_disposition',
  async execute(rawInput, ctx) {
    const input = claimApplyDispositionInputSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const { translate } = await resolveTranslations()
    return applyDisposition(ctx, forkEm(ctx), scope, input.claimId, input.proposedStatus, input.note ?? null, translate)
  },
}

const recordCustomerReplyCommand: CommandHandler<unknown, { claimId: string; recorded: true; language: string }> = {
  id: 'selena_demo.customer_reply.record',
  async execute(rawInput, ctx) {
    const input = customerReplyRecordCommandInputSchema.parse(rawInput)
    const scope = resolveCommandScope(ctx)
    const reply = input.reply ?? extractReplyFromProposalPayload(input.proposalPayload, input.claimId)
    if (!reply) throw new Error('[internal] No customer reply found for this claim in the approved proposal')
    return recordCustomerReply(ctx, input.claimId, reply, scope, notifyReplyRecorded)
  },
}

registerCommand(startReviewCommand)
registerCommand(gatePrepareCommand)
registerCommand(gateEvaluateCommand)
registerCommand(gateRecordBlockCommand)
registerCommand(applyDispositionCommand)
registerCommand(recordCustomerReplyCommand)
