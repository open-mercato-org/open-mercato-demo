import type { EntityManager } from '@mikro-orm/postgresql'
import type { EnricherContext, ResponseEnricher } from '@open-mercato/shared/lib/crud/response-enricher'
import { PROSPECT_ENRICHER_TARGET } from './constants'
import type { BizdevPipelineRun } from './entities'
import { listPipelineRuns } from '../lib/projection'

type ProspectRecord = Record<string, unknown> & { id?: unknown; customerCompanyId?: unknown }

export type PipelineChip = 'researching' | 'research_failed' | 'matching' | 'drafting' | 'no_hook' | 'draft_failed' | null

export type BizdevAgentsEnrichment = {
  chip: PipelineChip
  process: string | null
  step: string | null
  status: string | null
  message: string | null
  canRetry: boolean
  retryProcess: 'research' | 'draft' | null
  prospectId: string | null
  companyId: string | null
}

type ChipState = Omit<BizdevAgentsEnrichment, 'prospectId' | 'companyId'>

const EMPTY: ChipState = { chip: null, process: null, step: null, status: null, message: null, canRetry: false, retryProcess: null }

export function chipFor(prospectRun: Pick<BizdevPipelineRun, 'status' | 'lastStep' | 'errorMessage' | 'matchReason' | 'lastProcess'> | null, companyRun: Pick<BizdevPipelineRun, 'status' | 'lastStep' | 'errorMessage' | 'lastProcess'> | null): ChipState {
  if (companyRun && companyRun.lastProcess === 'research') {
    if (companyRun.status === 'queued' || companyRun.status === 'running') {
      return { chip: 'researching', process: 'research', step: companyRun.lastStep, status: companyRun.status, message: null, canRetry: false, retryProcess: null }
    }
    if (companyRun.status === 'failed' && !prospectRun) {
      return { chip: 'research_failed', process: 'research', step: companyRun.lastStep, status: companyRun.status, message: companyRun.errorMessage ?? null, canRetry: true, retryProcess: 'research' }
    }
  }
  if (!prospectRun) return EMPTY
  const base = { process: prospectRun.lastProcess, step: prospectRun.lastStep, status: prospectRun.status }
  if (prospectRun.status === 'no_hook') {
    return { ...base, chip: 'no_hook', message: prospectRun.matchReason?.summary ?? null, canRetry: true, retryProcess: 'draft' }
  }
  if (prospectRun.status === 'draft_failed' || prospectRun.status === 'failed') {
    return { ...base, chip: 'draft_failed', message: prospectRun.errorMessage ?? null, canRetry: true, retryProcess: 'draft' }
  }
  if (prospectRun.status === 'queued' || prospectRun.status === 'running') {
    return { ...base, chip: prospectRun.lastStep === 'matching' ? 'matching' : 'drafting', message: null, canRetry: false, retryProcess: null }
  }
  return { ...base, chip: null, message: null, canRetry: false, retryProcess: null }
}

async function enrichProspects(records: ProspectRecord[], context: EnricherContext): Promise<Array<ProspectRecord & { _bizdevAgents: BizdevAgentsEnrichment }>> {
  const prospectIds = records.map((record) => record.id).filter((id): id is string => typeof id === 'string')
  const companyIds = records.map((record) => record.customerCompanyId).filter((id): id is string => typeof id === 'string')
  if (prospectIds.length === 0) return records.map((record) => ({ ...record, _bizdevAgents: { ...EMPTY, prospectId: null, companyId: null } }))
  const scope = { tenantId: context.tenantId, organizationId: context.organizationId }
  const rows = await listPipelineRuns((context.em as EntityManager).fork(), scope, { prospectIds, companyIds })
  const byProspect = new Map(rows.filter((row) => row.subjectKind === 'prospect').map((row) => [row.subjectId, row]))
  const byCompany = new Map(rows.filter((row) => row.subjectKind === 'company').map((row) => [row.subjectId, row]))
  return records.map((record) => {
    const prospectRun = typeof record.id === 'string' ? byProspect.get(record.id) ?? null : null
    const companyRun = typeof record.customerCompanyId === 'string' ? byCompany.get(record.customerCompanyId) ?? null : null
    return {
      ...record,
      _bizdevAgents: {
        ...chipFor(prospectRun, companyRun),
        prospectId: typeof record.id === 'string' ? record.id : null,
        companyId: typeof record.customerCompanyId === 'string' ? record.customerCompanyId : null,
      },
    }
  })
}

const prospectPipelineEnricher: ResponseEnricher<ProspectRecord, ProspectRecord & { _bizdevAgents: BizdevAgentsEnrichment }> = {
  id: 'bizdev_agents.prospect-pipeline',
  targetEntity: PROSPECT_ENRICHER_TARGET,
  features: ['bizdev_agents.history.view'],
  priority: 15,
  timeout: 2000,
  critical: false,
  cacheableOnListHit: false,
  fallback: { _bizdevAgents: null },
  async enrichOne(record, context) {
    const [enriched] = await enrichProspects([record], context)
    return enriched
  },
  async enrichMany(records, context) {
    return enrichProspects(records, context)
  },
}

export const enrichers: ResponseEnricher[] = [prospectPipelineEnricher]

export default enrichers
