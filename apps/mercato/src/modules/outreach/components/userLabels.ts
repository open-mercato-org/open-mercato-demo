"use client"

import * as React from 'react'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'

type UserRow = { id?: unknown; email?: unknown; name?: unknown }
type UsersResponse = { items?: UserRow[] }

function labelFor(row: UserRow): [string, string] | null {
  if (typeof row.id !== 'string') return null
  const name = typeof row.name === 'string' && row.name.trim() ? row.name.trim() : null
  const email = typeof row.email === 'string' ? row.email : null
  return [row.id, name ?? email ?? row.id]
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
    const params = new URLSearchParams({ ids: key, pageSize: '100' })
    apiCall<UsersResponse>(`/api/auth/users?${params.toString()}`)
      .then((response) => {
        if (cancelled || !response.ok || !response.result) return
        const next: Record<string, string> = {}
        for (const row of response.result.items ?? []) {
          const entry = labelFor(row)
          if (entry) next[entry[0]] = entry[1]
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
