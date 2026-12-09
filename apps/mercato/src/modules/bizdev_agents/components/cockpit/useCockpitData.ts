"use client"

import * as React from 'react'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { isActiveRunStatus, type CockpitData } from '../../lib/cockpitModel'
import { fetchCockpit } from './cockpitApi'

const LIVE_EVENT_PATTERNS = ['bizdev_agents.pipeline.updated', 'prospects.*', 'outreach.*', 'delivery_projects.project.*'] as const
const REFETCH_DEBOUNCE_MS = 700
const ACTIVE_POLL_MS = 8000

export type CockpitDataState = {
  data: CockpitData | null
  loading: boolean
  failed: boolean
  refreshedAt: number | null
  reload: () => Promise<void>
  scheduleReload: () => void
  dropDraft: (draftId: string) => void
}

export function useCockpitData(strategyId: string | null): CockpitDataState {
  const [data, setData] = React.useState<CockpitData | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [failed, setFailed] = React.useState(false)
  const [refreshedAt, setRefreshedAt] = React.useState<number | null>(null)
  const requestSeq = React.useRef(0)
  const debounceTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  const reload = React.useCallback(async () => {
    const seq = requestSeq.current + 1
    requestSeq.current = seq
    try {
      const next = await fetchCockpit(strategyId)
      if (seq !== requestSeq.current) return
      setData(next)
      setFailed(false)
      setRefreshedAt(Date.now())
    } catch {
      if (seq === requestSeq.current) setFailed(true)
    } finally {
      if (seq === requestSeq.current) setLoading(false)
    }
  }, [strategyId])

  React.useEffect(() => {
    setLoading(true)
    void reload()
  }, [reload])

  const scheduleReload = React.useCallback(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => {
      debounceTimer.current = null
      void reload()
    }, REFETCH_DEBOUNCE_MS)
  }, [reload])

  React.useEffect(
    () => () => {
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
    },
    [],
  )

  useAppEvent(LIVE_EVENT_PATTERNS[0], scheduleReload, [scheduleReload])
  useAppEvent(LIVE_EVENT_PATTERNS[1], scheduleReload, [scheduleReload])
  useAppEvent(LIVE_EVENT_PATTERNS[2], scheduleReload, [scheduleReload])
  useAppEvent(LIVE_EVENT_PATTERNS[3], scheduleReload, [scheduleReload])

  const anyActive = !!data?.runs.some((run) => isActiveRunStatus(run.status))
  React.useEffect(() => {
    if (!anyActive) return
    const timer = setInterval(() => void reload(), ACTIVE_POLL_MS)
    return () => clearInterval(timer)
  }, [anyActive, reload])

  const dropDraft = React.useCallback((draftId: string) => {
    setData((current) => (current ? { ...current, drafts: current.drafts.filter((draft) => draft.id !== draftId) } : current))
  }, [])

  return { data, loading, failed, refreshedAt, reload, scheduleReload, dropDraft }
}
