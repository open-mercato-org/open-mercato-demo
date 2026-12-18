import type { DemoWorkflowKey, DemoWorkflowSpec } from './workflowsCatalog'

export type WorkflowStepSummary = { stepId: string; stepName: string; stepType: string }
export type WorkflowTransitionSummary = { fromStepId: string; toStepId: string; transitionName: string | null }

export type DemoWorkflowSummary = {
  id: string
  key: DemoWorkflowKey
  workflowId: string
  name: string
  description: string | null
  enabled: boolean
  lifecycle: string
  version: number
  updatedAt: string
  editorHref: string
  steps: WorkflowStepSummary[]
  transitions: WorkflowTransitionSummary[]
  spec: DemoWorkflowSpec
}

export type WorkflowPriceExample = { company: string; net: number; currency: string; quantityM2: number; allowancePct: number; city: string }

export type DemoWorkflowsResponse = {
  active: DemoWorkflowSummary[]
  drafts: DemoWorkflowSummary[]
  example: WorkflowPriceExample
}

export type TeamsPreview = {
  channel: string
  title: string
  body: string
  company: string
  quoteNumber: string
}

export type SimulateReplyResponse = {
  teams: { connected: boolean; message: TeamsPreview | null }
}
