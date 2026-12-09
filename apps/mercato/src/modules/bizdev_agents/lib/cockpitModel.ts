export const FUNNEL_STAGES = ['found', 'researching', 'scored', 'draft_ready', 'in_outreach', 'converted'] as const
export type FunnelStage = (typeof FUNNEL_STAGES)[number]

const PROSPECT_LEVEL_STAGES: ReadonlySet<FunnelStage> = new Set(['draft_ready', 'in_outreach', 'converted'])
const ACTIVE_RUN_STATUSES: ReadonlySet<string> = new Set(['queued', 'running'])
const BAND_RANK: Record<string, number> = { hot: 3, warm: 2, nurture: 1 }

export type CockpitStrategy = {
  id: string
  name: string
  versionId: string
  versionNumber: number
  publishedAt: string | null
  segment: string
  industries: string[]
  geographies: string[]
  seatTitles: string[]
  hotThreshold: number
  warmThreshold: number
  sizeMin: number | null
  sizeMax: number | null
}

export type CockpitCompany = {
  profileId: string
  customerCompanyId: string
  name: string | null
  domain: string | null
  researchStatus: string
  source: string
  discoveryReason: string | null
  createdAt: string | null
  updatedAt: string | null
}

export type CockpitProspect = {
  id: string
  customerCompanyId: string
  customerPersonId: string
  personName: string | null
  seatTitle: string | null
  seatRole: string | null
  score: number | null
  band: string | null
  outreachState: string
  draftStatus: string | null
  touches: number
  updatedAt: string | null
}

export type CockpitDraft = {
  id: string
  prospectId: string
  customerCompanyId: string | null
  personName: string | null
  companyName: string | null
  channel: string
  subject: string | null
  body: string
  hookTitle: string | null
  ownerName: string | null
  viewerMayApprove: boolean
  createdAt: string | null
  updatedAt: string | null
}

export type CockpitRun = {
  id: string
  subjectKind: string
  subjectId: string
  subjectName: string | null
  customerCompanyId: string | null
  prospectId: string | null
  lastProcess: string
  lastStep: string
  status: string
  errorMessage: string | null
  agentRunId: string | null
  workflowInstanceId: string | null
  startedAt: string | null
  finishedAt: string | null
  updatedAt: string | null
}

export type CockpitProject = { id: string; name: string; customerCompanyId: string | null }

export type CockpitData = {
  strategies: CockpitStrategy[]
  strategyId: string | null
  companies: CockpitCompany[]
  prospects: CockpitProspect[]
  drafts: CockpitDraft[]
  runs: CockpitRun[]
  projects: CockpitProject[]
}

export type FunnelLead = {
  prospectId: string
  personName: string | null
  seatTitle: string | null
  score: number | null
  band: string | null
}

export type FunnelCard = {
  id: string
  stage: FunnelStage
  companyName: string | null
  domain: string | null
  lead: FunnelLead | null
  prospectCount: number
  researchFailed: boolean
  agentProcess: string | null
  href: string
  updatedAt: string | null
}

export type CockpitKpis = {
  companies: number
  researched: number
  hot: number
  awaitingApproval: number
  inOutreach: number
  converted: number
}

export function isActiveRunStatus(status: string): boolean {
  return ACTIVE_RUN_STATUSES.has(status)
}

function compareProspects(left: CockpitProspect, right: CockpitProspect): number {
  const bandDelta = (BAND_RANK[right.band ?? ''] ?? 0) - (BAND_RANK[left.band ?? ''] ?? 0)
  if (bandDelta !== 0) return bandDelta
  return (right.score ?? -1) - (left.score ?? -1)
}

function isInOutreach(prospect: CockpitProspect): boolean {
  return prospect.touches > 0 || prospect.draftStatus === 'approved' || prospect.draftStatus === 'sent'
}

function stageOfProspects(prospects: CockpitProspect[], hasProject: boolean): { stage: FunnelStage; driver: CockpitProspect | null } | null {
  const converted = prospects.find((prospect) => prospect.outreachState === 'converted')
  if (converted || hasProject) return { stage: 'converted', driver: converted ?? null }
  const outreach = prospects.find(isInOutreach)
  if (outreach) return { stage: 'in_outreach', driver: outreach }
  const drafted = prospects.find((prospect) => prospect.draftStatus === 'pending_approval')
  if (drafted) return { stage: 'draft_ready', driver: drafted }
  const scored = prospects.find((prospect) => prospect.band !== null)
  if (scored) return { stage: 'scored', driver: scored }
  return null
}

function stageOfResearch(company: CockpitCompany, researchActive: boolean): FunnelStage {
  if (researchActive) return 'researching'
  if (company.researchStatus === 'researched') return 'scored'
  if (company.researchStatus === 'researching' || company.researchStatus === 'failed') return 'researching'
  return 'found'
}

function toLead(prospect: CockpitProspect): FunnelLead {
  return {
    prospectId: prospect.id,
    personName: prospect.personName,
    seatTitle: prospect.seatTitle,
    score: prospect.score,
    band: prospect.band,
  }
}

function activeRunFor(runs: CockpitRun[], companyId: string, prospectIds: Set<string>): CockpitRun | null {
  return (
    runs.find(
      (run) =>
        isActiveRunStatus(run.status) &&
        (run.customerCompanyId === companyId || (run.prospectId !== null && prospectIds.has(run.prospectId))),
    ) ?? null
  )
}

export function buildFunnelCards(data: Pick<CockpitData, 'companies' | 'prospects' | 'runs' | 'projects'>): FunnelCard[] {
  const prospectsByCompany = new Map<string, CockpitProspect[]>()
  for (const prospect of data.prospects) {
    const list = prospectsByCompany.get(prospect.customerCompanyId) ?? []
    list.push(prospect)
    prospectsByCompany.set(prospect.customerCompanyId, list)
  }
  const projectCompanies = new Set(data.projects.map((project) => project.customerCompanyId).filter((id): id is string => !!id))
  return data.companies.map((company) => {
    const prospects = [...(prospectsByCompany.get(company.customerCompanyId) ?? [])].sort(compareProspects)
    const activeRun = activeRunFor(data.runs, company.customerCompanyId, new Set(prospects.map((prospect) => prospect.id)))
    const researchActive = activeRun?.lastProcess === 'research'
    const advanced = stageOfProspects(prospects, projectCompanies.has(company.customerCompanyId))
    const prospectStage = researchActive && advanced?.stage === 'scored' ? null : advanced
    const stage = prospectStage?.stage ?? stageOfResearch(company, researchActive)
    const leadProspect = prospectStage?.driver ?? prospects[0] ?? null
    const lead = leadProspect ? toLead(leadProspect) : null
    const href =
      PROSPECT_LEVEL_STAGES.has(stage) && lead
        ? `/backend/outreach/prospects/${encodeURIComponent(lead.prospectId)}`
        : `/backend/prospects/companies/${encodeURIComponent(company.customerCompanyId)}`
    return {
      id: company.customerCompanyId,
      stage,
      companyName: company.name,
      domain: company.domain,
      lead,
      prospectCount: prospects.length,
      researchFailed: company.researchStatus === 'failed' && !researchActive,
      agentProcess: activeRun?.lastProcess ?? null,
      href,
      updatedAt: company.updatedAt,
    }
  })
}

export function groupByStage(cards: FunnelCard[]): Record<FunnelStage, FunnelCard[]> {
  const groups = Object.fromEntries(FUNNEL_STAGES.map((stage) => [stage, [] as FunnelCard[]])) as Record<FunnelStage, FunnelCard[]>
  for (const card of cards) groups[card.stage].push(card)
  for (const stage of FUNNEL_STAGES) {
    groups[stage].sort((left, right) => {
      if (!!left.agentProcess !== !!right.agentProcess) return left.agentProcess ? -1 : 1
      const scoreDelta = (right.lead?.score ?? -1) - (left.lead?.score ?? -1)
      if (scoreDelta !== 0) return scoreDelta
      return (right.updatedAt ?? '').localeCompare(left.updatedAt ?? '')
    })
  }
  return groups
}

export function computeKpis(data: Pick<CockpitData, 'companies' | 'prospects' | 'drafts' | 'projects'>, cards: FunnelCard[]): CockpitKpis {
  const companyIds = new Set(data.companies.map((company) => company.customerCompanyId))
  const projectCompanies = new Set(
    data.projects.map((project) => project.customerCompanyId).filter((id): id is string => !!id && companyIds.has(id)),
  )
  const convertedCompanies = new Set(cards.filter((card) => card.stage === 'converted').map((card) => card.id))
  for (const id of projectCompanies) convertedCompanies.add(id)
  return {
    companies: data.companies.length,
    researched: data.companies.filter((company) => company.researchStatus === 'researched').length,
    hot: data.prospects.filter((prospect) => prospect.band === 'hot').length,
    awaitingApproval: data.drafts.length,
    inOutreach: data.prospects.filter((prospect) => prospect.outreachState !== 'converted' && isInOutreach(prospect)).length,
    converted: convertedCompanies.size,
  }
}

export function detectStageMoves(previous: ReadonlyMap<string, FunnelStage>, cards: FunnelCard[]): Set<string> {
  const moved = new Set<string>()
  if (previous.size === 0) return moved
  for (const card of cards) {
    const before = previous.get(card.id)
    if (before === undefined || before !== card.stage) moved.add(card.id)
  }
  return moved
}

export function summarizeStrategy(strategy: CockpitStrategy): { segment: string; countries: string; seats: string; thresholds: { hot: number; warm: number } } {
  return {
    segment: strategy.segment.trim() || strategy.industries.join(', '),
    countries: strategy.geographies.join(', '),
    seats: strategy.seatTitles.slice(0, 3).join(', '),
    thresholds: { hot: strategy.hotThreshold, warm: strategy.warmThreshold },
  }
}
