"use client"

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { apiCall, apiCallOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { LegalCaseDocumentItem, LegalCaseItem } from '../data/validators'
import {
  caseDocumentsApiPath,
  caseListApiPath,
  documentPath,
  readCaseDocuments,
  readCaseItems,
  readCaseMeeting,
  readStartReviewOutcome,
  type CaseMeeting,
} from '../lib/caseClient'

const QUIET_HEADERS = { 'x-om-forbidden-redirect': '0' }

export type LoadStatus = 'loading' | 'ready' | 'error'

export function useLegalCases(filters: { clientCompanyId?: string; sourceInteractionId?: string; id?: string } | null) {
  const [cases, setCases] = React.useState<LegalCaseItem[]>([])
  const [status, setStatus] = React.useState<LoadStatus>('loading')
  const [reloadToken, setReloadToken] = React.useState(0)
  const key = filters ? JSON.stringify(filters) : null
  React.useEffect(() => {
    if (!key) {
      setCases([])
      setStatus('ready')
      return
    }
    let cancelled = false
    setStatus('loading')
    apiCall<unknown>(caseListApiPath(JSON.parse(key)), { headers: QUIET_HEADERS })
      .then((call) => {
        if (cancelled) return
        setCases(call.ok ? readCaseItems(call.result) : [])
        setStatus(call.ok ? 'ready' : 'error')
      })
      .catch(() => {
        if (!cancelled) setStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [key, reloadToken])
  const reload = React.useCallback(() => setReloadToken((token) => token + 1), [])
  return { cases, status, reload }
}

export function useCaseDocuments(caseId: string | null) {
  const [documents, setDocuments] = React.useState<LegalCaseDocumentItem[]>([])
  const [meeting, setMeeting] = React.useState<CaseMeeting | null>(null)
  const [status, setStatus] = React.useState<LoadStatus>('loading')
  const [reloadToken, setReloadToken] = React.useState(0)
  React.useEffect(() => {
    if (!caseId) {
      setDocuments([])
      setMeeting(null)
      setStatus('ready')
      return
    }
    let cancelled = false
    setStatus((current) => (current === 'ready' && reloadToken > 0 ? current : 'loading'))
    apiCall<unknown>(caseDocumentsApiPath(caseId), { headers: QUIET_HEADERS })
      .then((call) => {
        if (cancelled) return
        setDocuments(call.ok ? readCaseDocuments(call.result) : [])
        setMeeting(call.ok ? readCaseMeeting(call.result) : null)
        setStatus(call.ok ? 'ready' : 'error')
      })
      .catch(() => {
        if (!cancelled) setStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [caseId, reloadToken])
  const reload = React.useCallback(() => setReloadToken((token) => token + 1), [])
  return { documents, meeting, status, reload }
}

/**
 * "Run AI review": starts the review for a case document through
 * `POST /api/legal_review/matters/start-review`, then opens the document page
 * where the matter header shows the agent progress.
 */
export function useRunCaseReview(contextId: string) {
  const t = useT()
  const router = useRouter()
  const [pendingMatterId, setPendingMatterId] = React.useState<string | null>(null)
  const { runMutation, retryLastMutation } = useGuardedMutation<{
    formId: string
    resourceKind: string
    resourceId: string
    retryLastMutation: () => Promise<boolean>
  }>({ contextId, blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation') })

  const runReview = React.useCallback(async (document: Pick<LegalCaseDocumentItem, 'matterId' | 'documentId'>) => {
    setPendingMatterId(document.matterId)
    const payload = { matterId: document.matterId }
    try {
      const call = await runMutation({
        operation: () => apiCallOrThrow<unknown>(
          '/api/legal_review/matters/start-review',
          { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) },
          { errorMessage: t('legal_review.cases.review.error', 'Could not start the AI review') },
        ),
        context: { formId: contextId, resourceKind: 'legal_review.matter', resourceId: document.matterId, retryLastMutation },
        mutationPayload: payload,
      })
      const outcome = readStartReviewOutcome(call.result)
      if (outcome === 'started') {
        flash(t('legal_review.cases.review.started', 'AI review started — opening the document'), 'success')
      } else if (outcome === 'already_running') {
        flash(t('legal_review.cases.review.alreadyRunning', 'An AI review is already running for this document'), 'info')
      } else {
        flash(t('legal_review.cases.review.notStarted', 'The AI review could not be started'), 'warning')
        return
      }
      router.push(documentPath(document.documentId))
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : t('legal_review.cases.review.error', 'Could not start the AI review')
      flash(message, 'error')
    } finally {
      setPendingMatterId(null)
    }
  }, [contextId, retryLastMutation, router, runMutation, t])

  return { runReview, pendingMatterId }
}
