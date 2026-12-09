"use client"

import { apiCall, apiCallOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import type { HistoryLike, RunLike } from './pipelineModel'

export const BIZDEV_AGENTS_API = '/api/bizdev_agents'

export type PipelineRunItem = RunLike & {
  id: string
  subjectId: string
  prospectId: string | null
  customerCompanyId: string | null
  agentRunId: string | null
  agentId: string | null
  workflowInstanceId: string | null
  startedAt: string | null
  finishedAt: string | null
  details: Record<string, unknown> | null
  updatedAt: string | null
}

export type HistoryItem = HistoryLike & {
  id: string
  createdAt: string
  actionLabel: string | null
  resourceKind: string | null
  resourceId: string | null
  actorUserId: string | null
  onBehalfOfUserId: string | null
  agentRunId: string | null
}

export type ProspectRow = {
  id: string
  customerCompanyId: string
  strategyId: string
  band: string | null
  nextAction: string | null
  outreachState: string | null
}

export async function fetchPipelineRuns(params: Record<string, string>): Promise<PipelineRunItem[]> {
  const query = new URLSearchParams(params)
  const call = await apiCallOrThrow<{ items?: PipelineRunItem[] }>(`${BIZDEV_AGENTS_API}/pipeline-runs?${query.toString()}`)
  return call.result?.items ?? []
}

export async function fetchPipelineHistory(params: Record<string, string>): Promise<HistoryItem[]> {
  const query = new URLSearchParams(params)
  const call = await apiCallOrThrow<{ items?: HistoryItem[] }>(`${BIZDEV_AGENTS_API}/pipeline-history?${query.toString()}`)
  return call.result?.items ?? []
}

export async function fetchProspectsFor(params: Record<string, string>): Promise<ProspectRow[]> {
  const query = new URLSearchParams({ pageSize: '20', ...params })
  const call = await apiCall<{ items?: ProspectRow[] }>(`/api/prospects/prospects?${query.toString()}`)
  return call.ok ? call.result?.items ?? [] : []
}

export async function startProcess(path: string, body: Record<string, unknown> = {}): Promise<{ executionId?: string } | null> {
  const call = await apiCallOrThrow<{ executionId?: string }>(`${BIZDEV_AGENTS_API}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return call.result ?? null
}

export async function fetchRollup<T>(kind: 'owner' | 'strategy' | 'hook'): Promise<T[]> {
  const call = await apiCallOrThrow<{ items?: T[] }>(`${BIZDEV_AGENTS_API}/rollups?kind=${kind}`)
  return call.result?.items ?? []
}
