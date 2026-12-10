"use client"

import * as React from 'react'
import { Page, PageHeader, PageBody } from '@open-mercato/ui/backend/Page'
import { Card, CardContent, CardHeader, CardTitle } from '@open-mercato/ui/primitives/card'
import { Badge, type BadgeVariant } from '@open-mercato/ui/primitives/badge'
import { Button } from '@open-mercato/ui/primitives/button'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { SelenaAuditEntry, SelenaTraceSummary } from '../../../../data/validators'

type ClaimAudit = { claimId: string; claimNumber: string | null; entries: SelenaAuditEntry[] }

type LoadState =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'not_found' }
  | { kind: 'ready'; audit: ClaimAudit; traces: SelenaTraceSummary }

const KIND_VARIANT: Record<SelenaAuditEntry['kind'], BadgeVariant> = {
  agent_run: 'info',
  gate: 'warning',
  human_decision: 'success',
  proposal_disposition: 'neutral',
  command: 'muted',
}

function formatLatency(ms: number | null): string {
  if (ms === null) return '—'
  return ms >= 1000 ? `${Math.round(ms / 100) / 10} s` : `${ms} ms`
}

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
  return (
    <Page>
      <PageHeader
        title={t('selena_demo.claimAudit.heading', 'Audit of claim {number}', { number: audit.claimNumber ?? audit.claimId })}
        description={t('selena_demo.claimAudit.description', 'Who decided what and when: agent runs, rule gate, human decisions and the commands that changed the claim.')}
        actions={(
          <Button asChild variant="outline">
            <a href={`/backend/warranty_claims/${audit.claimId}`}>{t('selena_demo.claimAudit.backToClaim', 'Back to claim')}</a>
          </Button>
        )}
      />
      <PageBody>
        <div className="flex flex-col gap-4">
          <Card data-testid="selena-claim-traces">
            <CardHeader>
              <CardTitle className="text-base">{t('selena_demo.claimAudit.traces', 'What the agents did')}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3 text-sm">
              {traces.runs.length === 0 ? <p className="text-muted-foreground">{t('selena_demo.claimAudit.noRuns', 'No agent runs yet.')}</p> : null}
              {traces.runs.map((run) => (
                <div key={run.runId} className="flex flex-col gap-1 border-b border-border pb-3 last:border-b-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{t(`selena_demo.agents.${run.agentId.replace('selena_demo.', '')}`, run.agentId)}</span>
                    <Badge variant={run.status === 'completed' ? 'success' : run.status === 'failed' ? 'error' : 'info'}>{run.status}</Badge>
                    <span className="text-muted-foreground">{formatLatency(run.latencyMs)}</span>
                    {run.tokens !== null ? <span className="text-muted-foreground">{t('selena_demo.claimAudit.tokens', '{tokens} tokens', { tokens: run.tokens })}</span> : null}
                    <Button asChild variant="link" size="sm">
                      <a href={run.href}>{t('selena_demo.claimAudit.openTrace', 'Open trace')}</a>
                    </Button>
                  </div>
                  <p>
                    {run.checked.length > 0
                      ? t('selena_demo.claimAudit.checked', 'Checked: {tools}', { tools: run.checked.join(', ') })
                      : t('selena_demo.claimAudit.checkedNothing', 'Used no tools.')}
                  </p>
                  {run.proposed ? <p className="text-muted-foreground">{t('selena_demo.claimAudit.proposed', 'Proposed: {proposal}', { proposal: run.proposed })}</p> : null}
                </div>
              ))}
            </CardContent>
          </Card>
          <Card data-testid="selena-claim-audit">
            <CardHeader>
              <CardTitle className="text-base">{t('selena_demo.claimAudit.timeline', 'Decision timeline')}</CardTitle>
            </CardHeader>
            <CardContent>
              <ol className="flex flex-col gap-3 text-sm">
                {audit.entries.map((entry, index) => (
                  <li key={`${entry.at}-${index}`} className="flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-muted-foreground">{new Date(entry.at).toLocaleString()}</span>
                      <Badge variant={KIND_VARIANT[entry.kind]}>{t(`selena_demo.claimAudit.kinds.${entry.kind}`, entry.kind)}</Badge>
                      {entry.href ? (
                        <Button asChild variant="link" size="sm"><a href={entry.href}>{entry.title}</a></Button>
                      ) : <span className="font-medium">{entry.title}</span>}
                      {entry.actor ? <span className="text-muted-foreground">{entry.actor}</span> : null}
                    </div>
                    {entry.detail ? <p className="text-muted-foreground">{entry.detail}</p> : null}
                  </li>
                ))}
              </ol>
            </CardContent>
          </Card>
        </div>
      </PageBody>
    </Page>
  )
}
