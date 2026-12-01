import { SOURCE_FLOW_STEPS, type SourceFlowStep } from '../data/constants'

export type StepState = 'done' | 'current' | 'blocked' | 'pending'

export type StepActor = { kind: 'agent' | 'person' | 'system'; name: string | null; agentId: string | null; onBehalfOfName: string | null }

export type StepperStep = { key: SourceFlowStep; state: StepState; actor: StepActor | null; note: string | null }

export type HistoryLike = {
  commandId: string
  actorKind: 'agent' | 'person' | 'system'
  actorName: string | null
  agentId: string | null
  onBehalfOfName: string | null
  executionState: string
}

export type RunLike = {
  subjectKind: string
  lastProcess: string
  lastStep: string
  status: string
  errorMessage: string | null
  matchReason: { summary: string } | null
}

export type ProspectLike = { band: string | null; outreachState: string | null } | null

const COMMAND_STEPS: Record<string, SourceFlowStep> = {
  'prospects.company.add': 'company_in',
  'prospects.fact.record': 'research',
  'prospects.seat.set': 'research',
  'outreach.draft.create': 'draft',
  'outreach.draft.update': 'draft',
  'outreach.draft.approve': 'approval',
  'outreach.touch.log': 'log_convert',
  'outreach.touch.record_outcome': 'log_convert',
}

function actorFrom(entry: HistoryLike): StepActor {
  return { kind: entry.actorKind, name: entry.actorName, agentId: entry.agentId, onBehalfOfName: entry.onBehalfOfName }
}

export function buildStepperModel(input: {
  history: readonly HistoryLike[]
  companyRun: RunLike | null
  prospectRun: RunLike | null
  prospect: ProspectLike
}): StepperStep[] {
  const actors = new Map<SourceFlowStep, StepActor>()
  for (const entry of input.history) {
    if (entry.executionState === 'undone') continue
    const step = COMMAND_STEPS[entry.commandId]
    if (step && !actors.has(step)) actors.set(step, actorFrom(entry))
  }
  const done = new Set<SourceFlowStep>(['strategy'])
  const notes = new Map<SourceFlowStep, string>()
  const blocked = new Set<SourceFlowStep>()
  let current: SourceFlowStep | null = null
  if (actors.has('company_in') || input.companyRun || input.prospect) done.add('company_in')
  const research = input.companyRun?.lastProcess === 'research' ? input.companyRun : null
  if (research?.status === 'running' || research?.status === 'queued') current = 'research'
  else if (research?.status === 'failed') {
    blocked.add('research')
    if (research.errorMessage) notes.set('research', research.errorMessage)
  } else if (actors.has('research') || research?.status === 'done' || input.prospect) done.add('research')
  if (input.prospect?.band) done.add('scoring')
  const draftRun = input.prospectRun?.lastProcess === 'draft' ? input.prospectRun : null
  if (draftRun?.status === 'no_hook') {
    blocked.add('hook_match')
    notes.set('hook_match', draftRun.matchReason?.summary ?? '')
  } else if (draftRun?.matchReason || actors.has('draft')) {
    done.add('hook_match')
    if (draftRun?.matchReason?.summary) notes.set('hook_match', draftRun.matchReason.summary)
  }
  if (draftRun && (draftRun.status === 'running' || draftRun.status === 'queued')) current = draftRun.lastStep === 'matching' ? 'hook_match' : 'draft'
  if (draftRun?.status === 'draft_failed') {
    blocked.add('draft')
    if (draftRun.errorMessage) notes.set('draft', draftRun.errorMessage)
  } else if (actors.has('draft')) done.add('draft')
  if (actors.has('approval')) done.add('approval')
  if (actors.has('log_convert') || input.prospect?.outreachState === 'converted') done.add('log_convert')
  const firstOpen = SOURCE_FLOW_STEPS.find((step) => !done.has(step) && !blocked.has(step)) ?? null
  const active = current ?? (blocked.size > 0 ? null : firstOpen)
  return SOURCE_FLOW_STEPS.map((key) => {
    const state: StepState = blocked.has(key) ? 'blocked' : done.has(key) ? 'done' : key === active ? 'current' : 'pending'
    return { key, state, actor: actors.get(key) ?? null, note: notes.get(key) ?? null }
  })
}
