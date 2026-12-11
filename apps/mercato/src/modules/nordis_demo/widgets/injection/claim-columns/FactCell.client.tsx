"use client"

import * as React from 'react'
import { Badge } from '@open-mercato/ui/primitives/badge'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { NordisClaimListFact } from '../../../data/validators'
import { countryFlag } from '../../../lib/flags'

export type NordisFactField = 'country' | 'sku' | 'lotNumber' | 'milestone' | 'waitingForMe'

const BATCH_LIMIT = 100
const CACHE_TTL_MS = 15000
const cache = new Map<string, { at: number; promise: Promise<NordisClaimListFact | null> }>()
let pending: Array<{ claimId: string; resolve: (fact: NordisClaimListFact | null) => void }> = []
let scheduled = false

async function flush(): Promise<void> {
  scheduled = false
  const batch = pending
  pending = []
  for (let offset = 0; offset < batch.length; offset += BATCH_LIMIT) {
    const chunk = batch.slice(offset, offset + BATCH_LIMIT)
    const ids = Array.from(new Set(chunk.map((entry) => entry.claimId)))
    try {
      const result = await readApiResultOrThrow<{ items: NordisClaimListFact[] }>(
        `/api/nordis_demo/claims/facts?ids=${encodeURIComponent(ids.join(','))}`,
      )
      const byId = new Map(result.items.map((item) => [item.claimId, item]))
      for (const entry of chunk) entry.resolve(byId.get(entry.claimId) ?? null)
    } catch {
      for (const entry of chunk) {
        cache.delete(entry.claimId)
        entry.resolve(null)
      }
    }
  }
}

function loadFact(claimId: string): Promise<NordisClaimListFact | null> {
  const cached = cache.get(claimId)
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) return cached.promise
  const promise = new Promise<NordisClaimListFact | null>((resolve) => {
    pending.push({ claimId, resolve })
    if (!scheduled) {
      scheduled = true
      setTimeout(() => { void flush() }, 0)
    }
  })
  cache.set(claimId, { at: Date.now(), promise })
  return promise
}

export default function NordisClaimFactCell({ claimId, field }: { claimId: unknown; field: NordisFactField }) {
  const t = useT()
  const [fact, setFact] = React.useState<NordisClaimListFact | null>(null)
  React.useEffect(() => {
    if (typeof claimId !== 'string' || claimId.length === 0) return
    let active = true
    void loadFact(claimId).then((value) => {
      if (active) setFact(value)
    })
    return () => {
      active = false
    }
  }, [claimId])
  if (!fact) return <span className="text-muted-foreground">—</span>
  if (field === 'country') {
    if (!fact.country) return <span className="text-muted-foreground">—</span>
    return <span title={fact.country}>{`${countryFlag(fact.country)} ${fact.country}`}</span>
  }
  if (field === 'sku') return <span>{fact.sku ?? '—'}</span>
  if (field === 'lotNumber') return <span className="font-mono text-xs">{fact.lotNumber ?? '—'}</span>
  if (field === 'milestone') {
    if (!fact.milestone) return <span className="text-muted-foreground">—</span>
    return <span>{t(`nordis_demo.claimInsight.milestones.${fact.milestone}`, fact.milestone)}</span>
  }
  return fact.waitingForMe
    ? <Badge variant="warning">{t('nordis_demo.columns.waitingForMeYes', 'Waiting for me')}</Badge>
    : <span className="text-muted-foreground">—</span>
}
