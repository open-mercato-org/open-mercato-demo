import { randomUUID } from 'node:crypto'
import type { EntityManager, FilterQuery } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { withAtomicFlush } from '@open-mercato/shared/lib/commands/flush'
import { extractUndoPayload, type UndoPayload } from '@open-mercato/shared/lib/commands/undo'
import type { CrudEventsConfig, CrudIndexerConfig } from '@open-mercato/shared/lib/crud/types'
import { isUniqueViolation } from '@open-mercato/shared/lib/db/pg-errors'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { getTelemetryRuntime } from '@open-mercato/shared/lib/telemetry/runtime'
import { DeliveryLeadLink } from '../data/entities'
import { LEAD_LINK_ENTITY_ID, LEAD_LINK_RESOURCE_KIND } from '../data/constants'
import { leadFromCallSchema, type LeadFromCallInput } from '../data/validators'
import {
  createCrmDeal,
  findOpenDealForPerson,
  loadDisplayNames,
  readCompanyLifecycle,
  setCompanyLifecycleStage,
} from '../lib/customersBridge'
import { runLeadConversion, type LeadConversionDeps, type LeadConversionResult, type LeadLinkRef } from '../lib/leadConversion'
import { loadPipelineConfig } from '../lib/pipelineConfig'
import type { DeliveryScope } from '../lib/runtime'
import { emitDeliveryCrud, forkEm, parseCommandInput, resolveScope, resolveUndoScope } from './shared'

const logger = createLogger('delivery_projects').child({ component: 'leads' })

export const leadLinkCrudEvents: CrudEventsConfig<DeliveryLeadLink> = {
  module: 'delivery_projects',
  entity: 'lead_link',
  persistent: true,
  buildPayload: (ctx) => ({
    id: ctx.identifiers.id,
    tenantId: ctx.identifiers.tenantId,
    organizationId: ctx.identifiers.organizationId,
    dealId: ctx.entity?.dealId ?? null,
    prospectId: ctx.entity?.prospectId ?? null,
    touchId: ctx.entity?.touchId ?? null,
  }),
}

export const leadLinkCrudIndexer: CrudIndexerConfig<DeliveryLeadLink> = {
  entityType: LEAD_LINK_ENTITY_ID,
}

type LeadLinkSnapshot = {
  id: string
  tenantId: string
  organizationId: string
  dealId: string
  prospectId: string | null
  touchId: string | null
}

type LeadUndo = UndoPayload<LeadLinkSnapshot>

async function findLink(em: EntityManager, scope: DeliveryScope, where: Record<string, unknown>): Promise<DeliveryLeadLink | null> {
  return findOneWithDecryption(
    em,
    DeliveryLeadLink,
    { ...where, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null } as FilterQuery<DeliveryLeadLink>,
    {},
    scope,
  )
}

function toRef(link: DeliveryLeadLink | null): LeadLinkRef | null {
  return link ? { id: link.id, dealId: link.dealId } : null
}

function buildDeps(ctx: CommandRuntimeContext, em: EntityManager, scope: DeliveryScope): LeadConversionDeps {
  return {
    findLinkByTouch: async (touchId) => toRef(await findLink(em, scope, { touchId })),
    findLinkByDeal: async (dealId) => toRef(await findLink(em, scope, { dealId })),
    loadPipelineConfig: () => loadPipelineConfig(ctx.container, scope),
    reportMissingPipelineConfig: () => {
      const error = new Error('[internal] BizDev pipeline is not configured; creating the lead in the default pipeline')
      logger.error('BizDev pipeline config missing', { tenantId: scope.tenantId, organizationId: scope.organizationId })
      getTelemetryRuntime()?.reportError(error, { module: 'delivery_projects', code: 'delivery_projects.pipeline_config_missing' })
    },
    findOpenDealForPerson: (personId, pipelineId) => findOpenDealForPerson(em, scope, personId, pipelineId),
    loadDisplayNames: (personId, companyId) => loadDisplayNames(em, scope, personId, companyId),
    createDeal: (request) => createCrmDeal(ctx, scope, request),
    createLink: async (link) => {
      const entity = em.create(DeliveryLeadLink, {
        id: randomUUID(),
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        dealId: link.dealId,
        prospectId: link.prospectId,
        touchId: link.touchId,
      })
      try {
        await withAtomicFlush(em, [() => { em.persist(entity) }], { transaction: true, label: 'delivery_projects.lead_link.create' })
      } catch (err) {
        if (!isUniqueViolation(err)) throw err
        em.clear()
        const existing = await findLink(forkEm(ctx), scope, { dealId: link.dealId })
        if (existing) return existing.id
        throw err
      }
      await emitDeliveryCrud(ctx, {
        action: 'created',
        entity,
        events: leadLinkCrudEvents,
        indexer: leadLinkCrudIndexer,
        resourceKind: LEAD_LINK_RESOURCE_KIND,
      })
      return entity.id
    },
    readCompanyLifecycle: (companyId) => readCompanyLifecycle(em, scope, companyId),
    setCompanyLifecycle: (companyId, lifecycleStage) => setCompanyLifecycleStage(ctx, scope, companyId, lifecycleStage),
  }
}

const createLeadFromCallCommand: CommandHandler<LeadFromCallInput, LeadConversionResult> = {
  id: 'delivery_projects.lead.create_from_call',
  isUndoable: true,
  async execute(rawInput, ctx) {
    const input = parseCommandInput(leadFromCallSchema, rawInput)
    const scope = resolveScope(ctx, rawInput)
    const em = forkEm(ctx)
    return runLeadConversion(buildDeps(ctx, em, scope), {
      prospectId: input.prospectId ?? null,
      personId: input.personId,
      companyId: input.companyId ?? null,
      ownerUserId: input.ownerUserId ?? null,
      touchId: input.touchId ?? null,
    })
  },
  buildLog: async ({ result, ctx, input }) => {
    const { translate } = await resolveTranslations()
    const scope = resolveScope(ctx, input)
    const created: LeadLinkSnapshot | null = result.createdLinkId
      ? {
          id: result.createdLinkId,
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
          dealId: result.dealId,
          prospectId: input?.prospectId ?? null,
          touchId: input?.touchId ?? null,
        }
      : null
    return {
      actionLabel: translate('delivery_projects.audit.lead.createFromCall', 'Create lead from booked call'),
      resourceKind: LEAD_LINK_RESOURCE_KIND,
      resourceId: result.leadLinkId,
      parentResourceKind: 'customers.deal',
      parentResourceId: result.dealId,
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      snapshotAfter: created,
      payload: { undo: { before: null, after: created } satisfies LeadUndo, outcome: result.outcome },
    }
  },
  undo: async ({ logEntry, ctx }) => {
    const after = extractUndoPayload<LeadUndo>(logEntry)?.after
    if (!after) return
    const scope = resolveUndoScope(ctx, after)
    const em = forkEm(ctx)
    const link = await findLink(em, scope, { id: after.id })
    if (!link) return
    await withAtomicFlush(em, [() => { link.deletedAt = new Date() }], { transaction: true, label: 'delivery_projects.lead_link.undo' })
    await emitDeliveryCrud(ctx, {
      action: 'deleted',
      entity: link,
      events: leadLinkCrudEvents,
      indexer: leadLinkCrudIndexer,
      resourceKind: LEAD_LINK_RESOURCE_KIND,
      undo: true,
    })
  },
}

registerCommand(createLeadFromCallCommand)
