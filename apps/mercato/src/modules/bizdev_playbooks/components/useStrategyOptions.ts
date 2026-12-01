"use client"

import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchCrudList } from '@open-mercato/ui/backend/utils/crud'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import type { StrategyListItem } from '../api/strategies/route'

export type StrategyOption = { value: string; label: string }

export function useStrategyOptions(): { options: StrategyOption[]; isLoading: boolean } {
  const scopeVersion = useOrganizationScopeVersion()
  const query = useQuery<StrategyListItem[]>({
    queryKey: ['bizdev_playbooks', 'strategy-options', scopeVersion],
    staleTime: 60 * 1000,
    queryFn: async () => {
      const data = await fetchCrudList<StrategyListItem>('bizdev_playbooks/strategies', {
        pageSize: 100,
        sortField: 'name',
        sortDir: 'asc',
      })
      return data?.items ?? []
    },
  })
  const options = React.useMemo(
    () => (query.data ?? []).map((strategy) => ({ value: strategy.id, label: strategy.name })),
    [query.data],
  )
  return { options, isLoading: query.isLoading }
}
