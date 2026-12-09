import { z } from 'zod'

export const bizdevAgentsTag = 'BizDev agents'

export const bizdevAgentsErrorSchema = z
  .object({
    error: z.string(),
    code: z.string().optional(),
  })
  .passthrough()

export const processStartedSchema = z.object({
  ok: z.literal(true),
  executionId: z.string().uuid(),
  deduplicated: z.boolean(),
  process: z.enum(['scout', 'research', 'draft']),
  subjectId: z.string().uuid(),
})

export const pipelineRunSchema = z.object({
  id: z.string().uuid(),
  subjectKind: z.string(),
  subjectId: z.string().uuid(),
  customerCompanyId: z.string().uuid().nullable(),
  customerPersonId: z.string().uuid().nullable(),
  prospectId: z.string().uuid().nullable(),
  strategyId: z.string().uuid().nullable(),
  lastProcess: z.string(),
  lastStep: z.string(),
  status: z.string(),
  processInstanceId: z.string().uuid().nullable(),
  workflowInstanceId: z.string().uuid().nullable(),
  agentRunId: z.string().nullable(),
  agentId: z.string().nullable(),
  onBehalfOfUserId: z.string().uuid().nullable(),
  matchReason: z
    .object({ hookId: z.string().nullable(), hookTitle: z.string().nullable(), summary: z.string(), failedOn: z.string().nullable() })
    .nullable(),
  errorMessage: z.string().nullable(),
  details: z.record(z.string(), z.unknown()).nullable(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
})

export const historyItemSchema = z.object({
  id: z.string().uuid(),
  createdAt: z.string(),
  commandId: z.string(),
  actionLabel: z.string().nullable(),
  resourceKind: z.string().nullable(),
  resourceId: z.string().nullable(),
  actorKind: z.enum(['agent', 'person', 'system']),
  actorUserId: z.string().uuid().nullable(),
  actorName: z.string().nullable(),
  agentId: z.string().nullable(),
  onBehalfOfUserId: z.string().uuid().nullable(),
  onBehalfOfName: z.string().nullable(),
  agentRunId: z.string().nullable(),
  executionState: z.string(),
})
