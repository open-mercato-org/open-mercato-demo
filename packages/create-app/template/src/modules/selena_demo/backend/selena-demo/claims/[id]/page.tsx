"use client"

import * as React from 'react'
import { Page, PageHeader, PageBody } from '@open-mercato/ui/backend/Page'
import { Button } from '@open-mercato/ui/primitives/button'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { ArrowLeft, History, Sparkles } from 'lucide-react'
import type { SelenaAuditEntry, SelenaTraceSummary } from '../../../../data/validators'
import { StorySection } from '../../../../components/StorySection'
import { AuditSummaryStrip } from '../../../../components/audit/AuditSummaryStrip'
import { AgentRunFeed } from '../../../../components/audit/AgentRunFeed'
import { DecisionTimeline } from '../../../../components/audit/DecisionTimeline'
import { summarizeAudit } from '../../../../components/audit/auditPresentation'

type ClaimAudit = { claimId: string; claimNumber: string | null; entries: SelenaAuditEntry[] }

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'not_found' }
  | { kind: 'ready'; audit: ClaimAudit; traces: SelenaTraceSummary }

export default function SelenaClaimAuditPage({ params }: { params?: { id?: string } }) {
  const t = useT()
  const claimId = typeof params?.id === 'string' ? params.id : ''
  const [state, setState] = React.useState<LoadState>({ kind: 'loading' })

  const load = React.useCallback(async () => {
    if (!claimId) {
      setState({ kind: 'not_found' })
      return
    }
    const encoded = encodeURIComponent(claimId)
    const [audit, traces] = await Promise.all([
      apiCall<ClaimAudit>(`/api/selena_demo/claims/${encoded}/audit`),
      apiCall<SelenaTraceSummary>(`/api/selena_demo/claims/${encoded}/traces`),
    ])
    if (audit.status === 404 || traces.status === 404) setState({ kind: 'not_found' })
    else if (!audit.ok || !traces.ok || !audit.result || !traces.result) setState({ kind: 'error' })
    else setState({ kind: 'ready', audit: audit.result, traces: traces.result })
  }, [claimId])

  React.useEffect(() => {
    void load()
  }, [load])

  useAppEvent('workflows.instance.*', () => { void load() }, [load])
  useAppEvent('warranty_claims.claim.status_changed', () => { void load() }, [load])

  if (state.kind === 'loading') return <Page><PageBody><LoadingMessage label={t('selena_demo.claimAudit.loading', 'Loading audit…')} /></PageBody></Page>
  if (state.kind === 'error') return <Page><PageBody><ErrorMessage label={t('selena_demo.claimAudit.loadError', 'Could not load the claim audit.')} /></PageBody></Page>
  if (state.kind === 'not_found') {
    return (
      <Page>
        <PageBody>
          <RecordNotFoundState label={t('selena_demo.errors.claimNotFound', 'Claim not found')} backHref="/backend/warranty_claims" />
        </PageBody>
      </Page>
    )
  }

  const { audit, traces } = state
  const summary = summarizeAudit(audit.entries, traces.runs)
  return (
    <Page>
      <PageHeader
        title={t('selena_demo.claimAudit.heading', 'Audit of claim {number}', { number: audit.claimNumber ?? audit.claimId })}
        description={t('selena_demo.claimAudit.description', 'Who decided what and when: agent runs, rule gate, human decisions and the commands that changed the claim.')}
        actions={(
          <Button asChild variant="outline">
            <a href={`/backend/warranty_claims/${audit.claimId}`}>
              <ArrowLeft className="size-4" aria-hidden />
              {t('selena_demo.claimAudit.backToClaim', 'Back to claim')}
            </a>
          </Button>
        )}
      />
      <PageBody>
        <div className="flex flex-col gap-4">
          <AuditSummaryStrip summary={summary} />
          <div className="grid gap-4 xl:grid-cols-5">
            <StorySection
              testId="selena-claim-traces"
              className="xl:col-span-2"
              icon={<Sparkles className="size-4" aria-hidden />}
              title={t('selena_demo.claimAudit.traces', 'What the agents did')}
              description={t('selena_demo.claimAudit.tracesHint', 'Each agent run with the data it looked up and what it proposed.')}
            >
              <AgentRunFeed runs={traces.runs} />
            </StorySection>
            <StorySection
              testId="selena-claim-audit"
              className="xl:col-span-3"
              icon={<History className="size-4" aria-hidden />}
              title={t('selena_demo.claimAudit.timeline', 'Decision timeline')}
              description={t('selena_demo.claimAudit.timelineHint', 'Everything that happened to the claim, oldest first.')}
            >
              <DecisionTimeline entries={audit.entries} />
            </StorySection>
          </div>
        </div>
      </PageBody>
    </Page>
  )
}
