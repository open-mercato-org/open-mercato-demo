"use client"

import * as React from 'react'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'

const STORAGE_KEY = 'nordis_demo.branding'

let pending: Promise<boolean> | null = null

function readCached(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) === 'on'
  } catch {
    return false
  }
}

function writeCached(nordis: boolean) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, nordis ? 'on' : 'off')
  } catch {
    return
  }
}

function fetchBranding(): Promise<boolean> {
  if (pending) return pending
  pending = apiCall<{ nordis?: boolean }>('/api/nordis_demo/branding')
    .then((response) => {
      const nordis = response.ok && response.result?.nordis === true
      writeCached(nordis)
      return nordis
    })
    .catch(() => false)
    .finally(() => {
      setTimeout(() => {
        pending = null
      }, 0)
    })
  return pending
}

export function useNordisBranding(): boolean {
  const [nordis, setNordis] = React.useState<boolean>(false)

  React.useEffect(() => {
    let active = true
    if (readCached()) setNordis(true)
    void fetchBranding().then((value) => {
      if (active) setNordis(value)
    })
    return () => {
      active = false
    }
  }, [])

  return nordis
}
