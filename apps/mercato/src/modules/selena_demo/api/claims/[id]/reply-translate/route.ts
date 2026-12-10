import { NextResponse } from 'next/server'
import { z } from 'zod'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { isCrudHttpError, translateCrudErrorBody } from '@open-mercato/shared/lib/crud/errors'
import { readJsonSafe } from '@open-mercato/shared/lib/http/readJsonSafe'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import {
  claimReplyTextSchema,
  claimReplyTranslateSchema,
  claimReplyTranslationOutputSchema,
} from '../../../../data/validators'
import { loadPendingReplyProposal } from '../../../../lib/pendingReply'
import { SELENA_REPLY_TRANSLATOR_AGENT_ID, buildReplyTranslationPrompt } from '../../../../lib/replyEdit'
import { resolveSelenaRouteContext } from '../../../../lib/routeContext'

const logger = createLogger('selena_demo').child({ component: 'claim-reply-translate' })

type RouteContext = { params: Promise<{ id?: string }> }

type RbacService = {
  loadAcl?: (userId: string, scope: { tenantId: string; organizationId: string }) => Promise<{ features: string[]; isSuperAdmin: boolean }>
}

export const metadata = {
  POST: { requireAuth: true, requireFeatures: ['selena_demo.view', 'agent_orchestrator.proposals.dispose'] },
}

const claimIdSchema = z.string().uuid()

const POLISH = 'pl'

export async function POST(req: Request, ctx: RouteContext) {
  const { translate } = await resolveTranslations()
  try {
    const params = await ctx.params
    const claimId = claimIdSchema.safeParse(params.id)
    if (!claimId.success) {
      return NextResponse.json({ error: translate('selena_demo.errors.invalidClaimId', 'Invalid claim id') }, { status: 400 })
    }
    const body = claimReplyTranslateSchema.safeParse(await readJsonSafe(req, {}))
    if (!body.success) {
      return NextResponse.json({ error: translate('selena_demo.errors.invalidTranslation', 'Invalid translation request') }, { status: 400 })
    }
    const context = await resolveSelenaRouteContext(req, translate)
    const { reply, organizationId, tenantId } = await loadPendingReplyProposal(context, claimId.data, translate)
    const toCustomer = body.data.direction === 'to_customer'
    const prompt = buildReplyTranslationPrompt({
      sourceLanguage: toCustomer ? POLISH : reply.language,
      targetLanguage: toCustomer ? reply.language : POLISH,
      text: { subject: body.data.subject, body: body.data.body },
      reference: toCustomer ? { subject: reply.subject, body: reply.body } : reply.translationPl,
    })
    const rbacService = context.container.resolve<RbacService>('rbacService')
    const acl = (await rbacService.loadAcl?.(context.userId, { tenantId, organizationId })) ?? null
    const runtime = await import('@open-mercato/ai-assistant/modules/ai_assistant/lib/agent-runtime')
    const registry = await import('@open-mercato/ai-assistant/modules/ai_assistant/lib/agent-registry')
    await registry.loadAgentRegistry()
    const result = await runtime.runAiAgentObject({
      agentId: SELENA_REPLY_TRANSLATOR_AGENT_ID,
      input: prompt,
      authContext: {
        tenantId,
        organizationId,
        userId: context.userId,
        features: acl?.features ?? [],
        isSuperAdmin: acl?.isSuperAdmin ?? false,
      },
      container: context.container,
      output: { schemaName: 'ClaimReplyTranslation', schema: claimReplyTranslationOutputSchema, mode: 'generate' },
    })
    if (result.mode !== 'generate') throw new Error('[internal] reply translator must run in generate mode')
    const translated = claimReplyTranslationOutputSchema.parse(result.object)
    return NextResponse.json({ subject: translated.subject.trim(), body: translated.body.trim() })
  } catch (err) {
    if (isCrudHttpError(err)) return NextResponse.json(translateCrudErrorBody(err.body, translate), { status: err.status })
    reportError(err, { module: 'selena_demo', code: 'selena_demo.claim_reply_translate_failed', logger })
    return NextResponse.json({ error: translate('selena_demo.errors.translationFailed', 'The agent could not translate the reply') }, { status: 502 })
  }
}

const errorSchema = z.object({ error: z.string() })

export const openApi: OpenApiRouteDoc = {
  tag: 'Selena Demo',
  summary: 'Re-translate an edited customer reply with the reply translator agent',
  methods: {
    POST: {
      summary: 'Translate the edited reply text to the customer language or to Polish. Persists nothing.',
      requestBody: { contentType: 'application/json', schema: claimReplyTranslateSchema },
      responses: [{ status: 200, description: 'Translated subject and body', schema: claimReplyTextSchema }],
      errors: [
        { status: 400, description: 'Invalid claim id, body or missing organization', schema: errorSchema },
        { status: 401, description: 'Unauthorized', schema: errorSchema },
        { status: 404, description: 'Claim not found', schema: errorSchema },
        { status: 409, description: 'No reply waiting for approval', schema: errorSchema },
        { status: 502, description: 'The translator agent failed', schema: errorSchema },
      ],
    },
  },
}
