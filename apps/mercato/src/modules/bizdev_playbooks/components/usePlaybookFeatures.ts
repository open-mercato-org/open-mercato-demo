"use client"

import { useQuery } from '@tanstack/react-query'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { hasAllFeatures } from '@open-mercato/shared/lib/auth/featureMatch'

export const PLAYBOOK_FEATURES = [
  'bizdev_playbooks.strategies.manage',
  'bizdev_playbooks.strategies.publish',
  'bizdev_playbooks.hooks.manage',
  'bizdev_playbooks.hooks.publish',
] as const

export type PlaybookPermissions = {
  canManageStrategies: boolean
  canPublishStrategies: boolean
  canManageHooks: boolean
  canPublishHooks: boolean
  isLoading: boolean
}

export function usePlaybookPermissions(): PlaybookPermissions {
  const query = useQuery<string[]>({
    queryKey: ['feature-check', 'bizdev_playbooks'],
    staleTime: 5 * 60 * 1000,
    queryFn: async () => {
      const call = await apiCall<{ granted?: unknown[] }>('/api/auth/feature-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ features: [...PLAYBOOK_FEATURES] }),
      })
      if (!call.ok) return []
      const granted = call.result?.granted
      return Array.isArray(granted) ? granted.map((entry) => String(entry)) : []
    },
  })
  const granted = query.data ?? []
  return {
    canManageStrategies: hasAllFeatures(['bizdev_playbooks.strategies.manage'], granted),
    canPublishStrategies: hasAllFeatures(['bizdev_playbooks.strategies.publish'], granted),
    canManageHooks: hasAllFeatures(['bizdev_playbooks.hooks.manage'], granted),
    canPublishHooks: hasAllFeatures(['bizdev_playbooks.hooks.publish'], granted),
    isLoading: query.isLoading,
  }
}
