import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import { getCommandInterceptorHttpRejection } from '@open-mercato/shared/lib/commands/errors'
import { runRouteMutationGuards } from '@open-mercato/shared/lib/crud/route-mutation-guard'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import { claimReplyDecisionSchema } from '../../../../data/validators'
import { loadPendingReplyProposal, readFirstOptionId } from '../../../../lib/pendingReply'
import { isReplyEdited, replaceReplyInProposalPayload } from '../../../../lib/replyEdit'
import { resolveSelenaRouteContext } from '../../../../lib/routeContext'

const logger = createLogger('selena_demo').child({ component: 'claim-reply-decision' })

type RouteContext = { params: Promise<{ id?: string }> }

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['selena_demo.view', 'agent_orchestrator.proposals.dispose'] },
}

const claimIdSchema = z.string().uuid()

export async function POST(req: Request, ctx: RouteContext) {
  const { translate } = await resolveTranslations()
  try {
    const params = await ctx.params
    const claimId = claimIdSchema.safeParse(params.id)
    if (!claimId.success) {
      return NextResponse.json({ error: translate('selena_demo.errors.invalidClaimId', 'Invalid claim id') }, { status: 400 })
    }
    const body = claimReplyDecisionSchema.safeParse(await readJsonSafe(req, {}))
    if (!body.success) {
      return NextResponse.json({ error: translate('selena_demo.errors.invalidDecision', 'Invalid decision') }, { status: 400 })
    }
    const context = await resolveSelenaRouteContext(req, translate)
    const { proposal, reply, organizationId, tenantId } = await loadPendingReplyProposal(context, claimId.data, translate)
    const proposalId = proposal.id
    const verdict = body.data.verdict
    const selectedOptionId = readFirstOptionId(proposal.payload)
    const edit = verdict === 'approve' && body.data.reply && isReplyEdited(reply, body.data.reply) ? body.data.reply : null
    const editedPayload = edit ? replaceReplyInProposalPayload(proposal.payload, claimId.data, selectedOptionId, edit) : null
    if (edit && !editedPayload) {
      return NextResponse.json({ error: translate('selena_demo.errors.noPendingReply', 'This claim has no reply waiting for approval') }, { status: 409 })
    }
    const guarded = await runRouteMutationGuards({
      container: context.container,
      req,
      auth: { userId: context.userId, tenantId, organizationId },
      input: {
        resourceKind: 'agent_orchestrator.proposal',
        resourceId: proposalId,
        operation: 'custom',
        mutationPayload: { claimId: claimId.data, verdict, edited: !!editedPayload },
      },
    })
    if (!guarded.ok) return guarded.response
    const commandCtx: CommandRuntimeContext = {
      container: context.container,
      auth: context.auth as CommandRuntimeContext['auth'],
      organizationScope: null,
      selectedOrganizationId: organizationId,
      organizationIds: [organizationId],
      request: req,
      auditCorrelation: { proposalId },
    }
    const disposition = verdict === 'reject' ? 'rejected' : editedPayload ? 'edited' : 'approved'
    const reason = verdict === 'reject'
      ? body.data.reason || translate('selena_demo.claimInsight.act.rejectedReason', 'Rejected on the claim page')
      : editedPayload
        ? body.data.reason || translate('selena_demo.claimInsight.reply.editedReason', 'Reply edited on the claim page')
        : null
    const commandBus = context.container.resolve<CommandBus>('commandBus')
    await commandBus.execute('agent_orchestrator.proposals.dispose', {
      input: {
        proposalId,
        tenantId,
        organizationId,
        userId: context.userId,
        disposition,
        ...(verdict === 'approve' && selectedOptionId ? { selectedOptionId } : {}),
        ...(editedPayload ? { payload: editedPayload } : {}),
        ...(reason ? { reason } : {}),
      },
      ctx: commandCtx,
    })
    await guarded.runAfterSuccess()
    return NextResponse.json({ proposalId, verdict, edited: !!editedPayload })
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
    const interceptorRejection = getCommandInterceptorHttpRejection(err)
    if (interceptorRejection) return NextResponse.json(interceptorRejection.body, { status: interceptorRejection.status })
    reportError(err, { module: 'selena_demo', code: 'selena_demo.claim_reply_decision_failed', logger })
    return NextResponse.json({ error: translate('selena_demo.errors.replyDecisionFailed', 'Could not record the reply decision') }, { status: 500 })
  }
}

const errorSchema = z.object({ error: z.string() })

export const openApi: OpenApiRouteDoc = {
  tag: 'Selena Demo',
  summary: 'Approve (optionally with an edited text) or reject the drafted customer reply of a demo claim',
  methods: {
    POST: {
      summary: 'Dispose the pending communicator proposal of the claim as the signed-in user',
      requestBody: { contentType: 'application/json', schema: claimReplyDecisionSchema },
      responses: [{ status: 200, description: 'Decision recorded', schema: z.object({ proposalId: z.string().uuid(), verdict: z.enum(['approve', 'reject']), edited: z.boolean() }) }],
      errors: [
        { status: 400, description: 'Invalid claim id, body or missing organization', schema: errorSchema },
        { status: 401, description: 'Unauthorized', schema: errorSchema },
        { status: 404, description: 'Claim not found', schema: errorSchema },
        { status: 409, description: 'No reply waiting for approval', schema: errorSchema },
      ],
    },
  },
}
