import {
  BIZDEV_DEAL_SOURCE,
  LIFECYCLE_CUSTOMER,
  LIFECYCLE_OPPORTUNITY,
  NAME_MAX_LENGTH,
} from '../data/constants'
import type { PipelineConfig } from '../data/validators'

export type LeadConversionInput = {
  prospectId: string | null
  personId: string
  companyId: string | null
  ownerUserId: string | null
  touchId: string | null
}

export type LeadLinkRef = {
  id: string
  dealId: string
}

export type CreateDealRequest = {
  title: string
  pipelineId: string | null
  pipelineStageId: string | null
  ownerUserId: string | null
  personIds: string[]
  companyIds: string[]
  source: string
}

export type LeadConversionDeps = {
  findLinkByTouch: (touchId: string) => Promise<LeadLinkRef | null>
  findLinkByDeal: (dealId: string) => Promise<LeadLinkRef | null>
  loadPipelineConfig: () => Promise<PipelineConfig | null>
  reportMissingPipelineConfig: () => void
  findOpenDealForPerson: (personId: string, pipelineId: string | null) => Promise<string | null>
  loadDisplayNames: (personId: string, companyId: string | null) => Promise<{ person: string | null; company: string | null }>
  createDeal: (request: CreateDealRequest) => Promise<string>
  createLink: (link: { dealId: string; prospectId: string | null; touchId: string | null }) => Promise<string>
  readCompanyLifecycle: (companyId: string) => Promise<string | null | undefined>
  setCompanyLifecycle: (companyId: string, lifecycleStage: string) => Promise<void>
}

export type LeadConversionOutcome = 'already_linked' | 'linked_existing_deal' | 'created_deal'

export type LeadConversionResult = {
  outcome: LeadConversionOutcome
  dealId: string
  leadLinkId: string
  createdLinkId: string | null
  lifecycleUpdated: boolean
}

export function buildLeadTitle(names: { person: string | null; company: string | null }): string {
  const parts = [names.company, names.person].filter((value): value is string => typeof value === 'string' && value.trim().length > 0)
  const title = parts.length > 0 ? `Lead — ${parts.map((part) => part.trim()).join(' / ')}` : 'Lead'
  if (title.length <= NAME_MAX_LENGTH) return title
  return `${title.slice(0, NAME_MAX_LENGTH - 1).trimEnd()}…`
}

export function shouldPromoteToOpportunity(current: string | null | undefined): boolean {
  const normalized = typeof current === 'string' ? current.trim().toLowerCase() : ''
  return normalized !== LIFECYCLE_CUSTOMER && normalized !== LIFECYCLE_OPPORTUNITY
}

async function promoteCompany(deps: LeadConversionDeps, companyId: string | null): Promise<boolean> {
  if (!companyId) return false
  const current = await deps.readCompanyLifecycle(companyId)
  if (!shouldPromoteToOpportunity(current)) return false
  await deps.setCompanyLifecycle(companyId, LIFECYCLE_OPPORTUNITY)
  return true
}

export async function runLeadConversion(deps: LeadConversionDeps, input: LeadConversionInput): Promise<LeadConversionResult> {
  if (input.touchId) {
    const existing = await deps.findLinkByTouch(input.touchId)
    if (existing) {
      return { outcome: 'already_linked', dealId: existing.dealId, leadLinkId: existing.id, createdLinkId: null, lifecycleUpdated: false }
    }
  }

  const config = await deps.loadPipelineConfig()
  if (!config) deps.reportMissingPipelineConfig()
  const pipelineId = config?.pipelineId ?? null

  const openDealId = await deps.findOpenDealForPerson(input.personId, pipelineId)
  if (openDealId) {
    const existingLink = await deps.findLinkByDeal(openDealId)
    if (existingLink) {
      const lifecycleUpdated = await promoteCompany(deps, input.companyId)
      return { outcome: 'already_linked', dealId: openDealId, leadLinkId: existingLink.id, createdLinkId: null, lifecycleUpdated }
    }
    const linkId = await deps.createLink({ dealId: openDealId, prospectId: input.prospectId, touchId: input.touchId })
    const lifecycleUpdated = await promoteCompany(deps, input.companyId)
    return { outcome: 'linked_existing_deal', dealId: openDealId, leadLinkId: linkId, createdLinkId: linkId, lifecycleUpdated }
  }

  const names = await deps.loadDisplayNames(input.personId, input.companyId)
  const dealId = await deps.createDeal({
    title: buildLeadTitle(names),
    pipelineId,
    pipelineStageId: config?.leadStageId ?? null,
    ownerUserId: input.ownerUserId,
    personIds: [input.personId],
    companyIds: input.companyId ? [input.companyId] : [],
    source: BIZDEV_DEAL_SOURCE,
  })
  const linkId = await deps.createLink({ dealId, prospectId: input.prospectId, touchId: input.touchId })
  const lifecycleUpdated = await promoteCompany(deps, input.companyId)
  return { outcome: 'created_deal', dealId, leadLinkId: linkId, createdLinkId: linkId, lifecycleUpdated }
}
