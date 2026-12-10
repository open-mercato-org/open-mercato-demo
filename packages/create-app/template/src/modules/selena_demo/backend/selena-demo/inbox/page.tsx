"use client"

import * as React from 'react'
import { Page, PageHeader, PageBody } from '@open-mercato/ui/backend/Page'
import { Card, CardContent, CardHeader, CardTitle } from '@open-mercato/ui/primitives/card'
import { Badge, type BadgeVariant } from '@open-mercato/ui/primitives/badge'
import { Button } from '@open-mercato/ui/primitives/button'
import { LoadingMessage, ErrorMessage } from '@open-mercato/ui/backend/detail'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { apiCall, readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { countryFlag } from '../../../lib/flags'
import { SelenaWrongTenantAlert } from '../../../components/SelenaWrongTenantAlert'
import type { SelenaInboxItem, SelenaInboxStatus, SelenaInboundEmailResponse } from '../../../data/validators'

const INBOX_CONTEXT_ID = 'selena_demo.inbox'

const STATUS_VARIANT: Record<SelenaInboxStatus, BadgeVariant> = {
  not_sent: 'neutral',
  in_progress: 'info',
  waiting_for_me: 'warning',
  closed: 'success',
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

  return (
    <Page>
      <PageHeader
        title={t('selena_demo.inbox.title', 'Claim inbox (demo)')}
        description={t('selena_demo.inbox.description', 'Simulated incoming claim emails. Sending one creates a warranty claim and starts the claim handling process.')}
      />
      <PageBody>
        {!demoTenant ? <SelenaWrongTenantAlert /> : null}
        {error ? <ErrorMessage label={error} /> : null}
        {!items && !error ? <LoadingMessage label={t('selena_demo.inbox.loading', 'Loading inbox…')} /> : null}
        {items ? (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {items.map((item) => (
              <Card key={item.fixtureId} data-testid={`selena-inbox-${item.fixtureId}`}>
                <CardHeader className="gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <span aria-hidden="true" className="text-lg">{countryFlag(item.country)}</span>
                      <span className="font-medium text-foreground">{item.customerName}</span>
                    </div>
                    <Badge variant={STATUS_VARIANT[item.status]} dot>
                      {t(`selena_demo.inbox.status.${item.status}`, item.status)}
                    </Badge>
                  </div>
                  <CardTitle className="text-base">{item.subject}</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <Badge variant="outline" size="sm">{item.fixtureId}</Badge>
                    <Badge variant="muted" size="sm">{t(`selena_demo.inbox.language.${item.language}`, item.language.toUpperCase())}</Badge>
                    <span>{t('selena_demo.inbox.act', 'Act {act}', { act: item.act })}</span>
                    <span>{item.fromEmail}</span>
                  </div>
                  <p className="text-sm text-muted-foreground">{item.preview}</p>
                  <div className="flex items-center justify-between gap-2">
                    {item.claimId ? (
                      <Button asChild variant="link" size="sm">
                        <a href={`/backend/warranty_claims/${item.claimId}`}>
                          {t('selena_demo.inbox.openClaim', 'Open claim {number}', { number: item.claimNumber ?? '' })}
                        </a>
                      </Button>
                    ) : <span />}
                    <Button
                      size="sm"
                      onClick={() => { void send(item.fixtureId) }}
                      disabled={sending !== null || item.status !== 'not_sent'}
                    >
                      {sending === item.fixtureId
                        ? t('selena_demo.inbox.sending', 'Sending…')
                        : t('selena_demo.inbox.send', 'Send')}
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        ) : null}
      </PageBody>
    </Page>
  )
}
