"use client"

import { apiCall, apiCallOrThrow, withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader } from '@open-mercato/ui/backend/utils/optimisticLock'
import type { ListResponse, StrategyOption, TeamMember } from './types'

export const PROSPECTS_API = '/api/prospects'

export async function postProspectsAction<TResult = Record<string, unknown>>(
  path: string,
  body: Record<string, unknown>,
  updatedAt?: string | null,
): Promise<TResult | null> {
  const run = () =>
    apiCallOrThrow<TResult>(`${PROSPECTS_API}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const call = updatedAt ? await withScopedApiRequestHeaders(buildOptimisticLockHeader(updatedAt), run) : await run()
  return call.result ?? null
}

export async function fetchProspectsList<T>(path: string, params: Record<string, string>): Promise<ListResponse<T>> {
  const query = new URLSearchParams(params)
  const call = await apiCallOrThrow<ListResponse<T>>(`${PROSPECTS_API}${path}?${query.toString()}`)
  return call.result ?? { items: [], total: 0 }
}

export async function loadStrategyOptions(): Promise<StrategyOption[]> {
  const call = await apiCall<{ items?: Array<{ id?: unknown; name?: unknown }> }>(
    '/api/bizdev_playbooks/strategies?pageSize=100',
  )
  if (!call.ok || !call.result?.items) return []
  return call.result.items.flatMap((item) =>
    typeof item.id === 'string' ? [{ id: item.id, name: typeof item.name === 'string' ? item.name : item.id }] : [],
  )
}

export async function loadTeam(): Promise<TeamMember[]> {
  const call = await apiCall<{ items?: TeamMember[] }>(`${PROSPECTS_API}/team`)
  return call.ok && Array.isArray(call.result?.items) ? call.result.items : []
}

export async function loadUserLabels(ids: string[]): Promise<TeamMember[]> {
  const unique = Array.from(new Set(ids.filter((id) => id.length > 0))).slice(0, 100)
  if (unique.length === 0) return []
  const call = await apiCall<{ items?: TeamMember[] }>(`${PROSPECTS_API}/team?ids=${encodeURIComponent(unique.join(','))}`)
  return call.ok && Array.isArray(call.result?.items) ? call.result.items : []
}

export function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error ?? new Error('[internal] file read failed'))
    reader.readAsText(file)
  })
}
