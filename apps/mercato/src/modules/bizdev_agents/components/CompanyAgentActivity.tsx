"use client"

import * as React from 'react'
import { RotateCcw } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { Button } from '@open-mercato/ui/primitives/button'
import { BIZDEV_AGENTS_FEATURES } from '../data/constants'
import { isRunActive, isRunFailed } from '../lib/agentActivity'
import { AgentActivityPanel } from './AgentActivityPanel'
import { fetchPipelineRuns, startProcess, type PipelineRunItem } from './api'
import { useBizdevAccess } from './useBizdevAccess'
import { useBizdevMutation } from './useBizdevMutation'

const ACTIVE_POLL_MS = 8000

export function CompanyAgentActivity({ companyId }: { companyId: string }) {
  const t = useT()
  const access = useBizdevAccess()
  const mutate = useBizdevMutation(`bizdev-agents-research-${companyId}`)
  const [busy, setBusy] = React.useState(false)
  const [run, setRun] = React.useState<PipelineRunItem | null>(null)
  const [reloadKey, setReloadKey] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false
    fetchPipelineRuns({ companyId })
      .then((runs) => {
        if (cancelled) return
        setRun(runs.find((entry) => entry.subjectKind === 'company' && entry.subjectId === companyId && entry.lastProcess === 'research') ?? null)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [companyId, reloadKey])

  const active = !!run && isRunActive(run.status)

  React.useEffect(() => {
    if (!active) return
    const timer = setInterval(() => setReloadKey((value) => value + 1), ACTIVE_POLL_MS)
    return () => clearInterval(timer)
  }, [active])

  useAppEvent('bizdev_agents.pipeline.updated', () => setReloadKey((value) => value + 1))

  const rerun = async () => {
    setBusy(true)
    try {
      await mutate({ resourceId: companyId, payload: {}, operation: () => startProcess(`/companies/${companyId}/research`) })
      flash(t('bizdev_agents.flash.researchStarted', 'Research started'), 'success')
      setReloadKey((value) => value + 1)
    } catch {
      flash(t('bizdev_agents.flash.startFailed', 'Could not start the process'), 'error')
    } finally {
      setBusy(false)
    }
  }

  if (!access.loaded || !access.can(BIZDEV_AGENTS_FEATURES.historyView) || !run) return null
  const canRerun = isRunFailed(run.status) && access.can(BIZDEV_AGENTS_FEATURES.run)
  return (
    <div className="space-y-2">
      <AgentActivityPanel run={run} compact={!active} />
      {canRerun ? (
        <Button type="button" variant="outline" size="sm" onClick={rerun} disabled={busy} data-testid="bizdev-rerun-research">
          <RotateCcw className="size-4" aria-hidden="true" />
          {t('bizdev_agents.activity.rerunResearch', 'Run the research again')}
        </Button>
      ) : null}
    </div>
  )
}
