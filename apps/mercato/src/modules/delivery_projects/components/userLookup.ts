"use client"

import * as React from 'react'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import type { CrudFieldOption } from '@open-mercato/ui/backend/CrudForm'

type UserRow = { id?: unknown; email?: unknown; name?: unknown }
type UsersResponse = { items?: UserRow[] }

function toOption(row: UserRow): CrudFieldOption | null {
  if (typeof row.id !== 'string') return null
  const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : null
  const email = typeof row.email === 'string' ? row.email : null
  const label = name && email ? `${name} (${email})` : name ?? email ?? row.id
  return { value: row.id, label }
}

export async function loadUserOptions(query?: string): Promise<CrudFieldOption[]> {
  const params = new URLSearchParams({ page: '1', pageSize: '20' })
  if (query && query.trim()) params.set('search', query.trim())
  const response = await apiCall<UsersResponse>(`/api/auth/users?${params.toString()}`)
  if (!response.ok || !response.result) return []
  return (response.result.items ?? []).map(toOption).filter((option): option is CrudFieldOption => !!option)
}

export function useUserLabels(userIds: ReadonlyArray<string | null | undefined>): Record<string, string> {
  const [labels, setLabels] = React.useState<Record<string, string>>({})
  const key = React.useMemo(
    () => Array.from(new Set(userIds.filter((id): id is string => typeof id === 'string' && id.length > 0))).sort().join(','),
    [userIds],
  )
  React.useEffect(() => {
    if (!key) return
    let cancelled = false
    const params = new URLSearchParams({ ids: key })
    apiCall<UsersResponse>(`/api/auth/users?${params.toString()}`)
      .then((response) => {
        if (cancelled || !response.ok || !response.result) return
        const next: Record<string, string> = {}
        for (const row of response.result.items ?? []) {
          const option = toOption(row)
          if (option) next[option.value] = option.label
        }
        setLabels(next)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [key])
  return labels
}
