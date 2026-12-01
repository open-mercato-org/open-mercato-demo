import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { PROSPECTS_MANAGER_FEATURE } from '../../../../data/constants'
import { OutreachDraft, OutreachTouch } from '../../../../data/entities'
import { serializeDraft, serializeTouch } from '../../../../lib/serialization'
import { allowedChannelsForNextAction, channelForNextAction, CHANNEL_LIMITS } from '../../../../lib/channels'
import { resolveOutreachPeers, type PeerHook } from '../../../../lib/peers'
import { findLatestHold } from '../../../../lib/queries'
import { readRouteId, resolveOutreachRouteContext, toOutreachErrorResponse } from '../../../../lib/routeContext'
import { outreachErrorSchema, outreachTag } from '../../../openapi'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['outreach.view'] },
}

const RECENT_DRAFTS = 20
const RECENT_TOUCHES = 100

type RbacLike = {
  userHasAllFeatures: (userId: string, features: string[], scope: { tenantId: string | null; organizationId: string | null }) => Promise<boolean>
}

type RouteParams = { params: Promise<{ id?: string }> | { id?: string } }

export async function GET(req: Request, routeCtx: RouteParams) {
  try {
    const context = await resolveOutreachRouteContext(req)
    const prospectId = await readRouteId(routeCtx?.params)
    if (!prospectId) throw new CrudHttpError(404, { error: context.translate('outreach.errors.prospectNotFound', 'Prospect not found') })
    const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
    const container = context.ctx.container
    const peers = resolveOutreachPeers(container)
    const prospect = await peers.prospects.getProspect(prospectId, scope)
    if (!prospect) throw new CrudHttpError(404, { error: context.translate('outreach.errors.prospectNotFound', 'Prospect not found') })
    const em = (container.resolve('em') as EntityManager).fork()
    const [drafts, touches, facts, hold] = await Promise.all([
      findWithDecryption(
        em,
        OutreachDraft,
        { ...scope, deletedAt: null, prospectId } as FilterQuery<OutreachDraft>,
        { orderBy: { createdAt: 'desc' }, limit: RECENT_DRAFTS },
        scope,
      ),
      findWithDecryption(
        em,
        OutreachTouch,
        { ...scope, deletedAt: null, prospectId } as FilterQuery<OutreachTouch>,
        { orderBy: { occurredAt: 'desc' }, limit: RECENT_TOUCHES },
        scope,
      ),
      peers.prospects.listConfirmedFacts(prospect.customerCompanyId, scope),
      findLatestHold(em, scope, prospectId),
    ])
    const usedFactIds = Array.from(new Set(drafts.flatMap((draft) => draft.factsUsed ?? [])))
    const knownFactIds = new Set(facts.map((fact) => fact.id))
    const extraFacts = usedFactIds.filter((id) => !knownFactIds.has(id))
    const otherFacts = extraFacts.length > 0 ? await peers.prospects.getFacts(extraFacts, scope) : []
    const hookIds = Array.from(new Set(drafts.map((draft) => draft.hookId)))
    const hooks: Record<string, PeerHook> = {}
    for (const hookId of hookIds) {
      const hook = await peers.playbooks.getHook(scope, hookId)
      if (hook) hooks[hookId] = hook
    }
    let canResume = prospect.ownerUserId === context.userId
    if (!canResume) {
      try {
        const rbac = container.resolve('rbacService') as RbacLike
        canResume = await rbac.userHasAllFeatures(context.userId, [PROSPECTS_MANAGER_FEATURE], scope)
      } catch {
        canResume = false
      }
    }
    const pendingConnection = touches.find((touch) => touch.action === 'connection_request' && touch.outcome === 'pending') ?? null
    const dueTouch = touches.find((touch) => touch.followUpDueAt && (touch.outcome === 'pending' || touch.outcome === 'no_reply')) ?? null
    return NextResponse.json({
      prospect,
      suggestedChannel: channelForNextAction(prospect.nextAction),
      allowedChannels: allowedChannelsForNextAction(prospect.nextAction),
      channelLimits: CHANNEL_LIMITS,
      drafts: drafts.map((draft) => ({ ...serializeDraft(draft), createdAt: draft.createdAt.toISOString(), updatedAt: draft.updatedAt.toISOString() })),
      touches: touches.map((touch) => ({ ...serializeTouch(touch), updatedAt: touch.updatedAt.toISOString() })),
      facts: [...facts, ...otherFacts],
      hooks,
      pendingConnectionTouchId: pendingConnection?.id ?? null,
      followUpDueAt: dueTouch?.followUpDueAt ? new Date(dueTouch.followUpDueAt).toISOString() : null,
      latestHold: hold
        ? {
            id: hold.id,
            heldAt: hold.heldAt.toISOString(),
            resumedAt: hold.resumedAt ? hold.resumedAt.toISOString() : null,
            unansweredCount: hold.unansweredCount,
          }
        : null,
      viewer: {
        userId: context.userId,
        isOwner: prospect.ownerUserId === context.userId,
        isOperator: prospect.operatorUserId === context.userId,
        canResume,
      },
    })
  } catch (err) {
    return toOutreachErrorResponse(err, 'outreach.prospect.overview')
  }
}

export const openApi: OpenApiRouteDoc = {
  tag: outreachTag,
  summary: 'Outreach overview for a prospect',
  methods: {
    GET: {
      summary: 'Drafts, touches, facts and state for one prospect',
      description:
        'Returns everything the draft panel and the outreach tab need: the prospect summary and outreach state, the suggested channel, recent drafts with their hooks (status, published figures), confirmed company facts (source and date), the touch timeline, the pending connection request, the follow-up due date, the latest hold and what the viewer may do.',
      responses: [
        { status: 200, description: 'Overview', schema: z.object({ prospect: z.record(z.string(), z.unknown()) }).passthrough() },
        { status: 404, description: 'Prospect not found', schema: outreachErrorSchema },
      ],
    },
  },
}
