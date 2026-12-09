"use client"

import { apiCallOrThrow, readApiResultOrThrow, withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader } from '@open-mercato/ui/backend/utils/optimisticLock'
import type { CockpitData } from '../../lib/cockpitModel'
import { BIZDEV_AGENTS_API } from '../api'

export type DraftAction = 'approve' | 'discard'

export async function fetchCockpit(strategyId: string | null): Promise<CockpitData> {
  const query = strategyId ? `?${new URLSearchParams({ strategyId }).toString()}` : ''
  return readApiResultOrThrow<CockpitData>(`${BIZDEV_AGENTS_API}/cockpit${query}`)
}

export async function postDraftAction(draftId: string, action: DraftAction, updatedAt: string | null): Promise<void> {
  await withScopedApiRequestHeaders(buildOptimisticLockHeader(updatedAt), () =>
    apiCallOrThrow<Record<string, unknown>>(`/api/outreach/drafts/${encodeURIComponent(draftId)}/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({}),
    }),
  )
}
