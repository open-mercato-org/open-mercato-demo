"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { Button } from '@open-mercato/ui/primitives/button'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { BIZDEV_AGENTS_FEATURES } from '../data/constants'
import { fetchPipelineHistory, fetchPipelineRuns, fetchProspectsFor, startProcess, type HistoryItem, type PipelineRunItem, type ProspectRow } from './api'
import { buildStepperModel } from './pipelineModel'
import { PipelineHistoryList } from './PipelineHistoryList'
import { PipelineStepper } from './PipelineStepper'
import { useBizdevAccess } from './useBizdevAccess'
import { useBizdevMutation } from './useBizdevMutation'

type Subject = { kind: 'person' | 'company'; id: string }

type TabData = { runs: PipelineRunItem[]; history: HistoryItem[]; prospects: ProspectRow[] }

export function PipelineTab({ subject }: { subject: Subject }) {
  const t = useT()
  const access = useBizdevAccess()
  const mutate = useBizdevMutation(`bizdev-agents-pipeline-${subject.id}`)
  const [data, setData] = React.useState<TabData | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [reloadKey, setReloadKey] = React.useState(0)
  const param = subject.kind === 'person' ? 'personId' : 'companyId'
  const prospectParam = subject.kind === 'person' ? 'customerPersonId' : 'customerCompanyId'

  React.useEffect(() => {
    let cancelled = false
    setError(null)
    Promise.all([
      fetchPipelineRuns({ [param]: subject.id }),
      fetchPipelineHistory({ [param]: subject.id }),
      fetchProspectsFor({ [prospectParam]: subject.id }),
    ])
      .then(([runs, history, prospects]) => {
        if (!cancelled) setData({ runs, history, prospects })
      })
      .catch(() => {
        if (!cancelled) setError(t('bizdev_agents.tab.error', 'Failed to load the pipeline history.'))
      })
    return () => {
      cancelled = true
    }
  }, [param, prospectParam, subject.id, reloadKey, t])

  useAppEvent('bizdev_agents.pipeline.updated', () => setReloadKey((value) => value + 1))

  const companyId = subject.kind === 'company' ? subject.id : data?.prospects[0]?.customerCompanyId ?? null
  const prospect = data?.prospects[0] ?? null
  const companyRun = data?.runs.find((run) => run.subjectKind === 'company' && run.subjectId === companyId) ?? null
  const prospectRun = prospect ? data?.runs.find((run) => run.subjectKind === 'prospect' && run.subjectId === prospect.id) ?? null : null
  const steps = React.useMemo(
    () => buildStepperModel({ history: data?.history ?? [], companyRun, prospectRun, prospect: prospect ? { band: prospect.band, outreachState: prospect.outreachState } : null }),
    [companyRun, data?.history, prospect, prospectRun],
  )

  const runResearch = React.useCallback(async () => {
    if (!companyId) return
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
  }, [companyId, mutate, t])

  if (error) return <ErrorMessage label={error} />
  if (!data) return <LoadingMessage label={t('bizdev_agents.tab.loading', 'Loading the pipeline…')} />
  return (
    <div className="space-y-4" data-testid="bizdev-pipeline-tab">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{t('bizdev_agents.tab.stepperTitle', 'BizDev pipeline')}</h3>
        {companyId && access.can(BIZDEV_AGENTS_FEATURES.run) ? (
          <Button type="button" size="sm" variant="outline" onClick={runResearch} disabled={busy} data-testid="bizdev-rerun-research">
            {t('bizdev_agents.tab.reResearch', 'Re-research')}
          </Button>
        ) : null}
      </div>
      <PipelineStepper steps={steps} />
      <h3 className="text-sm font-semibold">{t('bizdev_agents.tab.historyTitle', 'Pipeline history')}</h3>
      <PipelineHistoryList items={data.history} />
    </div>
  )
}
