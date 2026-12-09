"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { Button } from '@open-mercato/ui/primitives/button'
import { SimpleTooltip } from '@open-mercato/ui/primitives/tooltip'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { BIZDEV_AGENTS_FEATURES } from '../data/constants'
import { fetchPipelineRuns, startProcess, type PipelineRunItem } from './api'
import { useBizdevAccess } from './useBizdevAccess'
import { useBizdevMutation } from './useBizdevMutation'

function isActive(run: PipelineRunItem | null): boolean {
  return !!run && run.lastProcess === 'scout' && (run.status === 'queued' || run.status === 'running')
}

export function FindCompaniesButton({ strategyId, published }: { strategyId: string; published: boolean }) {
  const t = useT()
  const access = useBizdevAccess()
  const mutate = useBizdevMutation(`bizdev-agents-scout-${strategyId}`)
  const [run, setRun] = React.useState<PipelineRunItem | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [reloadKey, setReloadKey] = React.useState(0)

  React.useEffect(() => {
    let cancelled = false
    fetchPipelineRuns({ strategyId })
      .then((runs) => {
        if (!cancelled) setRun(runs.find((entry) => entry.subjectKind === 'strategy' && entry.subjectId === strategyId) ?? null)
      })
      .catch(() => {
        if (!cancelled) setRun(null)
      })
    return () => {
      cancelled = true
    }
  }, [strategyId, reloadKey])

  useAppEvent('bizdev_agents.pipeline.updated', () => setReloadKey((value) => value + 1))

  if (!access.loaded || !access.can(BIZDEV_AGENTS_FEATURES.run)) return null
  const running = isActive(run)
  const added = typeof run?.details?.added === 'number' ? run.details.added : null

  const onClick = async () => {
    setBusy(true)
    try {
      await mutate({ resourceId: strategyId, payload: {}, operation: () => startProcess(`/strategies/${strategyId}/scout`) })
      flash(t('bizdev_agents.flash.scoutStarted', 'Finding companies on the live web…'), 'success')
      setReloadKey((value) => value + 1)
    } catch {
      flash(t('bizdev_agents.flash.startFailed', 'Could not start the process'), 'error')
    } finally {
      setBusy(false)
    }
  }

  const button = (
    <Button type="button" onClick={onClick} disabled={busy || running || !published} data-testid="bizdev-find-companies">
      {running ? t('bizdev_agents.scout.running', 'Finding companies…') : t('bizdev_agents.scout.button', 'Find companies')}
    </Button>
  )

  return (
    <span className="inline-flex items-center gap-2">
      {run && !running && run.lastProcess === 'scout' && added !== null ? (
        <span className="text-xs text-muted-foreground" data-testid="bizdev-scout-summary">
          {t('bizdev_agents.scout.lastRun', 'Last run added {count}', { count: added })}
        </span>
      ) : null}
      {published ? (
        button
      ) : (
        <SimpleTooltip content={t('bizdev_agents.scout.needsPublished', 'Publish a strategy version first — the scout searches using the published brief')}>
          <span tabIndex={0} className="inline-flex" data-testid="bizdev-find-companies-disabled-reason">
            {button}
          </span>
        </SimpleTooltip>
      )}
    </span>
  )
}
