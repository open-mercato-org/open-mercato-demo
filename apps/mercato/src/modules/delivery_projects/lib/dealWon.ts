import { LIFECYCLE_CUSTOMER, NAME_MAX_LENGTH, type MemberRole } from '../data/constants'
import type { MilestoneTemplateItem } from '../data/entities'
import type { PipelineConfig } from '../data/validators'
import { planMilestones, type PlannedMilestone } from './milestones'

export type WonDealSnapshot = {
  id: string
  title: string
  pipelineId: string | null
  ownerUserId: string | null
  companyIds: string[]
  personIds: string[]
  wonDate: string
}

export type DealWonDeps = {
  loadPipelineConfig: () => Promise<PipelineConfig | null>
  loadDeal: (dealId: string) => Promise<WonDealSnapshot | null>
  readCompanyLifecycle: (companyId: string) => Promise<string | null | undefined>
  setCompanyLifecycle: (companyId: string, lifecycleStage: string) => Promise<void>
  findProjectIdForDeal: (dealId: string) => Promise<string | null>
  createProjectFromDeal: (dealId: string) => Promise<string>
}

export type DealWonOutcome = 'skipped_no_config' | 'skipped_missing_deal' | 'skipped_other_pipeline' | 'already_exists' | 'created'

export type DealWonResult = {
  outcome: DealWonOutcome
  projectId: string | null
  accountUpdated: boolean
}

export function isBizdevDeal(deal: Pick<WonDealSnapshot, 'pipelineId'>, config: PipelineConfig | null): boolean {
  if (!config) return false
  return typeof deal.pipelineId === 'string' && deal.pipelineId === config.pipelineId
}

export async function handleDealWon(deps: DealWonDeps, dealId: string): Promise<DealWonResult> {
  const config = await deps.loadPipelineConfig()
  if (!config) return { outcome: 'skipped_no_config', projectId: null, accountUpdated: false }
  const deal = await deps.loadDeal(dealId)
  if (!deal) return { outcome: 'skipped_missing_deal', projectId: null, accountUpdated: false }
  if (!isBizdevDeal(deal, config)) return { outcome: 'skipped_other_pipeline', projectId: null, accountUpdated: false }

  let accountUpdated = false
  const companyId = deal.companyIds[0] ?? null
  if (companyId) {
    const current = await deps.readCompanyLifecycle(companyId)
    if ((current ?? '').trim().toLowerCase() !== LIFECYCLE_CUSTOMER) {
      await deps.setCompanyLifecycle(companyId, LIFECYCLE_CUSTOMER)
      accountUpdated = true
    }
  }

  const existing = await deps.findProjectIdForDeal(deal.id)
  if (existing) return { outcome: 'already_exists', projectId: existing, accountUpdated }
  const projectId = await deps.createProjectFromDeal(deal.id)
  return { outcome: 'created', projectId, accountUpdated }
}

export type DeliveryTeamHint = {
  operatorUserId?: string | null
  managerUserId?: string | null
}

export type PlannedMember = {
  userId: string
  role: MemberRole
}

export function planTeam(ownerUserId: string | null, hint: DeliveryTeamHint | null): PlannedMember[] {
  const candidates: Array<{ userId: string | null | undefined; role: MemberRole }> = [
    { userId: ownerUserId, role: 'lead' },
    { userId: hint?.operatorUserId, role: 'member' },
    { userId: hint?.managerUserId, role: 'sponsor' },
  ]
  const seen = new Set<string>()
  const members: PlannedMember[] = []
  for (const candidate of candidates) {
    const userId = typeof candidate.userId === 'string' ? candidate.userId.trim() : ''
    if (!userId || seen.has(userId)) continue
    seen.add(userId)
    members.push({ userId, role: candidate.role })
  }
  return members
}

export function buildProjectName(companyName: string | null, dealTitle: string): string {
  const base = companyName && companyName.trim() ? companyName.trim() : dealTitle.trim()
  const name = `Pilot — ${base}`
  if (name.length <= NAME_MAX_LENGTH) return name
  return `${name.slice(0, NAME_MAX_LENGTH - 1).trimEnd()}…`
}

export type ProjectPlan = {
  name: string
  dealId: string
  customerCompanyId: string | null
  customerPersonId: string | null
  ownerUserId: string | null
  startDate: string
  members: PlannedMember[]
  milestones: PlannedMilestone[]
}

export function planProjectFromDeal(input: {
  deal: WonDealSnapshot
  companyName: string | null
  startDate?: string | null
  templateItems: ReadonlyArray<MilestoneTemplateItem>
  teamHint: DeliveryTeamHint | null
}): ProjectPlan {
  const startDate = input.startDate ?? input.deal.wonDate
  return {
    name: buildProjectName(input.companyName, input.deal.title),
    dealId: input.deal.id,
    customerCompanyId: input.deal.companyIds[0] ?? null,
    customerPersonId: input.deal.personIds[0] ?? null,
    ownerUserId: input.deal.ownerUserId,
    startDate,
    members: planTeam(input.deal.ownerUserId, input.teamHint),
    milestones: planMilestones(startDate, input.templateItems),
  }
}
