"use client"

import * as React from 'react'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'

const STORAGE_KEY = 'selena_demo.branding'

let pending: Promise<boolean> | null = null

function readCached(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return window.sessionStorage.getItem(STORAGE_KEY) === 'on'
  } catch {
    return false
  }
}

function writeCached(selena: boolean) {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, selena ? 'on' : 'off')
  } catch {
    return
  }
}

function fetchBranding(): Promise<boolean> {
  if (pending) return pending
  pending = apiCall<{ selena?: boolean }>('/api/selena_demo/branding')
    .then((response) => {
      const selena = response.ok && response.result?.selena === true
      writeCached(selena)
      return selena
    })
    .catch(() => false)
    .finally(() => {
      setTimeout(() => {
        pending = null
      }, 0)
    })
  return pending
}

export function useSelenaBranding(): boolean {
  const [selena, setSelena] = React.useState<boolean>(false)

  React.useEffect(() => {
    let active = true
    if (readCached()) setSelena(true)
    void fetchBranding().then((value) => {
      if (active) setSelena(value)
    })
    return () => {
      active = false
    }
  }, [])

  return selena
}
