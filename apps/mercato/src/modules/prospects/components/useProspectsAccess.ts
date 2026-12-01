"use client"

import * as React from 'react'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { matchFeature } from '@open-mercato/shared/lib/auth/featureMatch'
import { PROSPECTS_FEATURES } from '../data/constants'

export type ProspectsAccess = {
  loaded: boolean
  userId: string | null
  can: (feature: string) => boolean
}

const ALL_FEATURES = Object.values(PROSPECTS_FEATURES)

export function useProspectsAccess(): ProspectsAccess {
  const [state, setState] = React.useState<{ loaded: boolean; userId: string | null; granted: string[] }>({
    loaded: false,
    userId: null,
    granted: [],
  })
  React.useEffect(() => {
    let cancelled = false
    apiCall<{ granted?: unknown[]; userId?: unknown }>('/api/auth/feature-check', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ features: ALL_FEATURES }),
    })
      .then((call) => {
        if (cancelled) return
        const granted = call.ok && Array.isArray(call.result?.granted) ? call.result.granted.map((entry) => String(entry)) : []
        const userId = call.ok && typeof call.result?.userId === 'string' ? call.result.userId : null
        setState({ loaded: true, userId, granted })
      })
      .catch(() => {
        if (!cancelled) setState({ loaded: true, userId: null, granted: [] })
      })
    return () => {
      cancelled = true
    }
  }, [])
  const can = React.useCallback(
    (feature: string) => state.granted.some((granted) => matchFeature(feature, granted)),
    [state.granted],
  )
  return { loaded: state.loaded, userId: state.userId, can }
}
