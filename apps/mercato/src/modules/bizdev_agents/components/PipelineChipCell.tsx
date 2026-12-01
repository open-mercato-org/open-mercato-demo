"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { Button } from '@open-mercato/ui/primitives/button'
import { StatusBadge, type StatusBadgeVariant } from '@open-mercato/ui/primitives/status-badge'
import type { BizdevAgentsEnrichment } from '../data/enrichers'
import { startProcess } from './api'
import { useBizdevMutation } from './useBizdevMutation'

const CHIP_VARIANTS: Record<string, StatusBadgeVariant> = {
  researching: 'info',
  matching: 'info',
  drafting: 'info',
  no_hook: 'neutral',
  draft_failed: 'error',
  research_failed: 'error',
}

const CHIP_FALLBACKS: Record<string, string> = {
  researching: 'Researching…',
  matching: 'Matching a hook…',
  drafting: 'Drafting…',
  no_hook: 'No hook fits',
  draft_failed: 'Draft failed',
  research_failed: 'Research failed',
}

function readEnrichment(value: unknown): BizdevAgentsEnrichment | null {
  if (!value || typeof value !== 'object') return null
  const record = value as Partial<BizdevAgentsEnrichment>
  return typeof record.canRetry === 'boolean' ? (record as BizdevAgentsEnrichment) : null
}

export function PipelineChipCell({ value }: { value: unknown }) {
  const t = useT()
  const enrichment = readEnrichment(value)
  const prospectId = enrichment?.prospectId ?? null
  const companyId = enrichment?.companyId ?? null
  const mutate = useBizdevMutation(`bizdev-agents-chip-${prospectId ?? 'row'}`)
  const [busy, setBusy] = React.useState(false)
  if (!enrichment?.chip) return null
  const retry = async () => {
    const path = enrichment.retryProcess === 'research' && companyId ? `/companies/${companyId}/research` : prospectId ? `/prospects/${prospectId}/draft` : null
    if (!path) return
    setBusy(true)
    try {
      await mutate({ resourceId: prospectId ?? companyId ?? '', payload: {}, operation: () => startProcess(path) })
      flash(t('bizdev_agents.flash.retryStarted', 'Retry started'), 'success')
    } catch {
      flash(t('bizdev_agents.flash.startFailed', 'Could not start the process'), 'error')
    } finally {
      setBusy(false)
    }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1" data-testid="bizdev-work-list-chip" data-chip={enrichment.chip} title={enrichment.message ?? undefined}>
      <StatusBadge variant={CHIP_VARIANTS[enrichment.chip] ?? 'neutral'} dot>
        {t(`bizdev_agents.chips.${enrichment.chip}`, CHIP_FALLBACKS[enrichment.chip] ?? enrichment.chip)}
      </StatusBadge>
      {enrichment.canRetry ? (
        <Button type="button" size="sm" variant="ghost" onClick={retry} disabled={busy} data-testid="bizdev-chip-retry">
          {t('bizdev_agents.chips.retry', 'Retry')}
        </Button>
      ) : null}
    </span>
  )
}
