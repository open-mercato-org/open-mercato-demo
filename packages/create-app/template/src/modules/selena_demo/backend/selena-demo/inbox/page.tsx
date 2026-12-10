"use client"

import * as React from 'react'
import { Page, PageHeader, PageBody } from '@open-mercato/ui/backend/Page'
import { ArrowRight, Inbox, Send } from 'lucide-react'
import { Button } from '@open-mercato/ui/primitives/button'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { LoadingMessage, ErrorMessage } from '@open-mercato/ui/backend/detail'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { apiCall, readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { SelenaWrongTenantAlert } from '../../../components/SelenaWrongTenantAlert'
import { StorySection } from '../../../components/StorySection'
import { NextStepCallout } from '../../../components/NextStepCallout'
import { InboxClaimCard, claimHref } from '../../../components/home/InboxClaimCard'
import type { SelenaInboxItem, SelenaInboundEmailResponse } from '../../../data/validators'

const INBOX_CONTEXT_ID = 'selena_demo.inbox'

const ACT_STORIES: Record<number, { title: string; story: string }> = {
  1: {
    title: 'A claim from Portugal',
    story: 'A distributor reports, in Portuguese, that the foam did not expand. The agents collect the evidence and find summer foam used in frost.',
  },
  2: {
    title: 'Where the agent stops',
    story: 'A high-value claim from a strategic customer. The agent proposes a decision, but the rule gate sends it to a person.',
  },
  3: {
    title: 'A lot cluster',
    story: 'Claims on the same lot arrive from several countries. A deterministic rule spots the cluster and opens a lot quality alert.',
  },
}

function groupByAct(items: readonly SelenaInboxItem[]): Array<{ act: number; items: SelenaInboxItem[] }> {
  const groups = new Map<number, SelenaInboxItem[]>()
  for (const item of items) {
    const group = groups.get(item.act) ?? []
    group.push(item)
    groups.set(item.act, group)
  }
  return Array.from(groups.entries())
    .sort(([left], [right]) => left - right)
    .map(([act, group]) => ({ act, items: group }))
}

export default function SelenaInboxPage() {
  const t = useT()
  const [items, setItems] = React.useState<SelenaInboxItem[] | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [sending, setSending] = React.useState<string | null>(null)
  const [demoTenant, setDemoTenant] = React.useState(true)
  const { runMutation, retryLastMutation } = useGuardedMutation({ contextId: INBOX_CONTEXT_ID })

  const load = React.useCallback(async () => {
    try {
      const result = await readApiResultOrThrow<{ items: SelenaInboxItem[]; demoTenant: boolean }>('/api/selena_demo/inbox')
      setItems(result.items)
      setDemoTenant(result.demoTenant)
      setError(null)
    } catch {
      setError(t('selena_demo.inbox.loadError', 'Could not load the demo inbox.'))
    }
  }, [t])

  React.useEffect(() => {
    void load()
  }, [load])

  useAppEvent('selena_demo.inbox.sent', () => { void load() }, [load])
  useAppEvent('warranty_claims.claim.status_changed', () => { void load() }, [load])
  useAppEvent('workflows.instance.*', () => { void load() }, [load])

  const send = React.useCallback(async (fixtureId: string) => {
    setSending(fixtureId)
    const payload = { fixtureId }
    try {
      const result = await runMutation({
        operation: async () => {
          const response = await apiCall<SelenaInboundEmailResponse>('/api/selena_demo/inbound-email', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(payload),
          })
          if (!response.ok || !response.result) throw new Error('[internal] inbound email request failed')
          return response.result
        },
        context: { formId: INBOX_CONTEXT_ID, resourceKind: 'selena_demo.inbound_email', retryLastMutation },
        mutationPayload: payload,
      })
      flash(
        result.created
          ? t('selena_demo.inbox.sent', 'Email delivered. Claim {number} created.', { number: result.claimNumber ?? result.claimId })
          : t('selena_demo.inbox.alreadySent', 'This email was already delivered as claim {number}.', { number: result.claimNumber ?? result.claimId }),
        'success',
      )
      await load()
    } catch {
      flash(t('selena_demo.inbox.sendError', 'Could not deliver the demo email.'), 'error')
    } finally {
      setSending(null)
    }
  }, [load, retryLastMutation, runMutation, t])

  const groups = React.useMemo(() => groupByAct(items ?? []), [items])
  const waiting = items?.find((item) => item.status === 'waiting_for_me' && item.claimId) ?? null
  const allNotSent = !!items && items.length > 0 && items.every((item) => item.status === 'not_sent')
  const firstFixture = items?.find((item) => item.act === 1) ?? items?.[0] ?? null
  const reviewing = items?.find((item) => item.status === 'waiting_for_person' && item.claimId) ?? null
  const workingCount = items?.filter((item) => item.status === 'in_progress').length ?? 0

  const nextStep = (() => {
    if (!demoTenant || !items) return null
    if (waiting?.claimId) {
      return (
        <NextStepCallout
          tone="warning"
          testId="selena-inbox-next-step"
          eyebrow={t('selena_demo.inbox.next.waitingEyebrow', 'Your decision')}
          description={t('selena_demo.inbox.next.waitingBody', 'A claim is waiting for your decision: {customer}, claim {number}.', {
            customer: waiting.customerName,
            number: waiting.claimNumber ?? '',
          })}
          action={(
            <Button asChild size="sm">
              <a href={claimHref(waiting.claimId)}>
                {t('selena_demo.inbox.next.openWaiting', 'Review the proposal')}
                <ArrowRight className="size-4" aria-hidden />
              </a>
            </Button>
          )}
        />
      )
    }
    if (reviewing?.claimId) {
      return (
        <NextStepCallout
          tone="warning"
          testId="selena-inbox-next-step"
          eyebrow={t('selena_demo.inbox.next.reviewerEyebrow', 'Waiting for a reviewer')}
          description={t('selena_demo.inbox.next.reviewerBody', '{customer}, claim {number}: the agents are done. Sign in as the technical advisor or quality manager to decide.', {
            customer: reviewing.customerName,
            number: reviewing.claimNumber ?? '',
          })}
          action={(
            <Button asChild size="sm" variant="outline">
              <a href={claimHref(reviewing.claimId)}>
                {t('selena_demo.inbox.next.openReviewing', 'Open the claim')}
                <ArrowRight className="size-4" aria-hidden />
              </a>
            </Button>
          )}
        />
      )
    }
    if (allNotSent && firstFixture) {
      return (
        <NextStepCallout
          tone="info"
          testId="selena-inbox-next-step"
          eyebrow={t('selena_demo.inbox.next.startEyebrow', 'Start here')}
          description={t('selena_demo.inbox.next.startBody', 'Start with Act 1: send the Portuguese claim and watch the agents work.')}
          action={(
            <Button size="sm" onClick={() => { void send(firstFixture.fixtureId) }} disabled={sending !== null}>
              <Send className="size-4" aria-hidden />
              {t('selena_demo.inbox.next.startAction', 'Send the first claim')}
            </Button>
          )}
        />
      )
    }
    if (workingCount > 0) {
      return (
        <NextStepCallout
          tone="info"
          testId="selena-inbox-next-step"
          eyebrow={t('selena_demo.inbox.next.workingEyebrow', 'Agents at work')}
          description={t('selena_demo.inbox.next.workingBody', 'The agents are analysing {count} claim(s). This page refreshes when a decision is needed.', { count: workingCount })}
        />
      )
    }
    return null
  })()

  return (
    <Page>
      <PageHeader
        title={t('selena_demo.inbox.title', 'Claim inbox (demo)')}
        description={t('selena_demo.inbox.description', 'Simulated incoming claim emails. Sending one creates a warranty claim and starts the claim handling process.')}
      />
      <PageBody>
        <div className="flex flex-col gap-4">
          {!demoTenant ? <SelenaWrongTenantAlert /> : null}
          {error ? <ErrorMessage label={error} /> : null}
          {!items && !error ? <LoadingMessage label={t('selena_demo.inbox.loading', 'Loading inbox…')} /> : null}
          {nextStep}
          {items && items.length === 0 ? (
            <EmptyState
              icon={<Inbox className="size-5" aria-hidden />}
              title={t('selena_demo.inbox.emptyTitle', 'No demo emails')}
              description={t('selena_demo.inbox.emptyDescription', 'The demo claim emails are not available. Seed the Selena demo and reload this page.')}
            />
          ) : null}
          {groups.map((group) => {
            const story = ACT_STORIES[group.act]
            const sentCount = group.items.filter((item) => item.status !== 'not_sent').length
            return (
              <StorySection
                key={group.act}
                testId={`selena-inbox-act-${group.act}`}
                step={group.act}
                title={t('selena_demo.inbox.actTitle', 'Act {act}: {title}', {
                  act: group.act,
                  title: story ? t(`selena_demo.inbox.acts.${group.act}.title`, story.title) : '',
                })}
                description={story ? t(`selena_demo.inbox.acts.${group.act}.story`, story.story) : undefined}
                aside={(
                  <span className="text-xs text-muted-foreground">
                    {t('selena_demo.inbox.actProgress', '{sent} of {total} sent', { sent: sentCount, total: group.items.length })}
                  </span>
                )}
              >
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {group.items.map((item) => (
                    <InboxClaimCard
                      key={item.fixtureId}
                      item={item}
                      sending={sending === item.fixtureId}
                      disabled={sending !== null || item.status !== 'not_sent'}
                      onSend={(fixtureId) => { void send(fixtureId) }}
                    />
                  ))}
                </div>
              </StorySection>
            )
          })}
        </div>
      </PageBody>
    </Page>
  )
}
