"use client"

import * as React from 'react'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { matchFeature } from '@open-mercato/shared/lib/auth/featureMatch'
import { BIZDEV_AGENTS_FEATURES } from '../data/constants'

const FEATURES = Object.values(BIZDEV_AGENTS_FEATURES)

export function useBizdevAccess() {
  const [granted, setGranted] = React.useState<string[] | null>(null)
  React.useEffect(() => {
    let cancelled = false
    apiCall<{ granted?: unknown[] }>('/api/auth/feature-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ features: FEATURES }),
    })
      .then((call) => {
        if (cancelled) return
        setGranted(call.ok && Array.isArray(call.result?.granted) ? call.result.granted.map((entry) => String(entry)) : [])
      })
      .catch(() => {
        if (!cancelled) setGranted([])
      })
    return () => {
      cancelled = true
    }
  }, [])
  const can = React.useCallback((feature: string) => (granted ?? []).some((entry) => matchFeature(feature, entry)), [granted])
  return { loaded: granted !== null, can }
}
