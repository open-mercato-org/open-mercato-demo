import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import type { EnricherContext, ResponseEnricher } from '@open-mercato/shared/lib/crud/response-enricher'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { ACTIVE_DRAFT_STATUSES, NOT_LOGGED_AFTER_DAYS, PROSPECT_ENRICHER_TARGET } from './constants'
import { OutreachDraft, OutreachTouch } from './entities'

type ProspectRecord = Record<string, unknown> & { id?: unknown; outreachState?: unknown }

export type OutreachEnrichment = {
  outreachState: string | null
  draftId: string | null
  draftStatus: string | null
  draftChannel: string | null
  draftApprovedAt: string | null
  notLogged: boolean
  pendingConnection: boolean
  followUpDueAt: string | null
  lastTouchAt: string | null
}

const DAY_MS = 86_400_000

function emptyEnrichment(record: ProspectRecord): OutreachEnrichment {
  return {
    outreachState: typeof record.outreachState === 'string' ? record.outreachState : null,
    draftId: null,
    draftStatus: null,
    draftChannel: null,
    draftApprovedAt: null,
    notLogged: false,
    pendingConnection: false,
    followUpDueAt: null,
    lastTouchAt: null,
  }
}

async function enrichProspects(records: ProspectRecord[], context: EnricherContext): Promise<Array<ProspectRecord & { _outreach: OutreachEnrichment }>> {
  const ids = records.map((record) => record.id).filter((id): id is string => typeof id === 'string')
  if (ids.length === 0) return records.map((record) => ({ ...record, _outreach: emptyEnrichment(record) }))
  const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
  const em = (context.em as EntityManager).fork()
  const [drafts, touches] = await Promise.all([
    findWithDecryption(
      em,
      OutreachDraft,
      { ...scope, deletedAt: null, prospectId: { $in: ids }, status: { $in: [...ACTIVE_DRAFT_STATUSES] } } as FilterQuery<OutreachDraft>,
      { orderBy: { updatedAt: 'desc' } },
      scope,
    ),
    findWithDecryption(
      em,
      OutreachTouch,
      { ...scope, deletedAt: null, prospectId: { $in: ids } } as FilterQuery<OutreachTouch>,
      { orderBy: { occurredAt: 'desc' } },
      scope,
    ),
  ])
  const now = Date.now()
  return records.map((record) => {
    const base = emptyEnrichment(record)
    const id = typeof record.id === 'string' ? record.id : null
    if (!id) return { ...record, _outreach: base }
    const draft = drafts.find((entry) => entry.prospectId === id) ?? null
    const prospectTouches = touches.filter((entry) => entry.prospectId === id)
    const dueTouch = prospectTouches.find((entry) => entry.followUpDueAt && (entry.outcome === 'pending' || entry.outcome === 'no_reply'))
    const approvedAt = draft?.approvedAt ? new Date(draft.approvedAt) : null
    return {
      ...record,
      _outreach: {
        ...base,
        draftId: draft?.id ?? null,
        draftStatus: draft?.status ?? null,
        draftChannel: draft?.channel ?? null,
        draftApprovedAt: approvedAt ? approvedAt.toISOString() : null,
        notLogged: draft?.status === 'approved' && !!approvedAt && now - approvedAt.getTime() > NOT_LOGGED_AFTER_DAYS * DAY_MS,
        pendingConnection: prospectTouches.some((entry) => entry.action === 'connection_request' && entry.outcome === 'pending'),
        followUpDueAt: dueTouch?.followUpDueAt ? new Date(dueTouch.followUpDueAt).toISOString() : null,
        lastTouchAt: prospectTouches[0] ? new Date(prospectTouches[0].occurredAt).toISOString() : null,
      },
    }
  })
}

const prospectOutreachEnricher: ResponseEnricher<ProspectRecord, ProspectRecord & { _outreach: OutreachEnrichment }> = {
  id: 'outreach.prospect-outreach',
  targetEntity: PROSPECT_ENRICHER_TARGET,
  features: ['outreach.view'],
  priority: 20,
  timeout: 2000,
  critical: false,
  cacheableOnListHit: false,
  fallback: { _outreach: null },
  async enrichOne(record, context) {
    const [enriched] = await enrichProspects([record], context)
    return enriched
  },
  async enrichMany(records, context) {
    return enrichProspects(records, context)
  },
}

export const enrichers: ResponseEnricher[] = [prospectOutreachEnricher]

export default enrichers
