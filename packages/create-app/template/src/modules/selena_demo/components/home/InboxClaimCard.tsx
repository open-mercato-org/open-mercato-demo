"use client"

import * as React from 'react'
import { ArrowRight, Send } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@open-mercato/ui/primitives/card'
import { Button } from '@open-mercato/ui/primitives/button'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { countryFlag } from '../../lib/flags'
import { SelenaStatusBadge } from '../SelenaStatusBadge'
import type { SelenaInboxItem } from '../../data/validators'

type InboxClaimCardProps = {
  item: SelenaInboxItem
  sending: boolean
  disabled: boolean
  onSend: (fixtureId: string) => void
}

export function claimHref(claimId: string): string {
  return `/backend/warranty_claims/${claimId}`
}

export function InboxClaimCard({ item, sending, disabled, onSend }: InboxClaimCardProps) {
  const t = useT()
  const highlighted = item.status === 'waiting_for_me' || item.status === 'waiting_for_person'
  return (
    <Card
      data-testid={`selena-inbox-${item.fixtureId}`}
      data-status={item.status}
      className={highlighted ? 'border-status-warning-border' : undefined}
    >
      <CardHeader className="gap-2">
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="text-xl leading-none">{countryFlag(item.country)}</span>
            <span className="truncate text-sm font-medium text-foreground">{item.customerName}</span>
          </div>
          <SelenaStatusBadge kind="inbox" value={item.status} live={item.status === 'in_progress'} />
        </div>
        <CardTitle className="text-base leading-snug">{item.subject}</CardTitle>
        <p className="text-xs text-muted-foreground">
          {item.fromName} · {t(`selena_demo.inbox.language.${item.language}`, item.language.toUpperCase())}
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="line-clamp-3 text-sm text-muted-foreground">{item.preview}</p>
        <div className="flex items-center justify-end gap-2">
          {item.claimId ? (
            <Button asChild variant={highlighted ? 'default' : 'outline'} size="sm">
              <a href={claimHref(item.claimId)}>
                {t('selena_demo.inbox.openClaim', 'Open claim {number}', { number: item.claimNumber ?? '' })}
                <ArrowRight className="size-4" aria-hidden />
              </a>
            </Button>
          ) : (
            <Button size="sm" onClick={() => onSend(item.fixtureId)} disabled={disabled}>
              {sending ? <Spinner size="sm" /> : <Send className="size-4" aria-hidden />}
              {sending ? t('selena_demo.inbox.sending', 'Sending…') : t('selena_demo.inbox.send', 'Send')}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
