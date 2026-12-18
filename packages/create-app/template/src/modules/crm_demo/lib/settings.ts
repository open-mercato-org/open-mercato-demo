import type { EntityManager } from '@mikro-orm/postgresql'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { CrmDemoSettings } from '../data/entities'
import { FIRST_ORDER_NUMBER } from './constants'
import { defaultPricingRules, mergePricingRules, type PricingRules } from './pricing/definitions'

export type CrmDemoSettingsScope = { tenantId: string; organizationId: string }

async function findSettings(em: EntityManager, scope: CrmDemoSettingsScope): Promise<CrmDemoSettings | null> {
  return findOneWithDecryption(
    em,
    CrmDemoSettings,
    { tenantId: scope.tenantId, organizationId: scope.organizationId },
    undefined,
    scope,
  )
}

export async function loadOrCreateSettings(em: EntityManager, scope: CrmDemoSettingsScope): Promise<CrmDemoSettings> {
  const existing = await findSettings(em, scope)
  if (existing) return existing
  const created = em.create(CrmDemoSettings, {
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
    pricingRules: defaultPricingRules(),
    rulesVersion: 1,
    agentMode: 'scripted',
    paused: false,
    nextOrderNumber: FIRST_ORDER_NUMBER,
    sequenceCounter: 0,
    priorityView: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  try {
    await em.persist(created).flush()
    return created
  } catch (err) {
    em.clear()
    const raced = await findSettings(em, scope)
    if (raced) return raced
    throw err
  }
}

export function getPricingRules(settings: Pick<CrmDemoSettings, 'pricingRules'>): PricingRules {
  return mergePricingRules(settings.pricingRules ?? null)
}
