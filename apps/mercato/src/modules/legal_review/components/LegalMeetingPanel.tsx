"use client"

import * as React from 'react'
import Link from 'next/link'
import { ExternalLink, FileSearch, Link2, Plus, Scale } from 'lucide-react'
import type { CalendarEventTypePanelProps } from '@open-mercato/core/modules/customers/calendar-event-types'
import { Button } from '@open-mercato/ui/primitives/button'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { apiCallOrThrow, withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader } from '@open-mercato/ui/backend/utils/optimisticLock'
import { surfaceRecordConflict } from '@open-mercato/ui/backend/conflicts'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { LegalCaseItem } from '../data/validators'
import {
  LEGAL_CASES_API,
  caseCreatePath,
  casePath,
  caseStatusVariant,
  companyPath,
  documentPath,
  pickReviewDocument,
} from '../lib/caseClient'
import { useCaseDocuments, useLegalCases } from './useCaseData'

export type LegalMeetingPanelProps = React.PropsWithChildren<CalendarEventTypePanelProps>

type RelatedTo = { id: string; kind?: string; label?: string }

export function readMeetingId(values: Readonly<Record<string, unknown>>): string | null {
  return typeof values.id === 'string' && values.id.length > 0 ? values.id : null
}

export function readClientCompany(values: Readonly<Record<string, unknown>>): RelatedTo | null {
  const related = values.relatedTo
  if (!related || typeof related !== 'object') return null
  const record = related as Record<string, unknown>
  if (typeof record.id !== 'string' || !record.id) return null
  if (record.kind !== undefined && record.kind !== 'company' && record.kind !== 'unknown') return null
  return { id: record.id, kind: typeof record.kind === 'string' ? record.kind : undefined, label: typeof record.label === 'string' ? record.label : undefined }
}

function LinkedCaseCard({ legalCase }: { legalCase: LegalCaseItem }) {
  const t = useT()
  const { documents, status } = useCaseDocuments(legalCase.id)
  const reviewDocument = pickReviewDocument(documents)
  return (
    <div className="flex flex-col gap-3" data-testid="legal-meeting-linked-case">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="font-mono text-xs text-muted-foreground">{legalCase.reference}</span>
          <span className="truncate text-sm font-semibold text-foreground">{legalCase.title}</span>
          <span className="text-sm text-muted-foreground">
            {t('legal_review.meetingPanel.client', 'Client')}:{' '}
            <Link href={companyPath(legalCase.clientCompanyId)} className="text-primary hover:underline">
              {legalCase.clientName}
            </Link>
          </span>
          <span className="text-xs text-muted-foreground">
            {status === 'loading'
              ? t('legal_review.cases.documents.loading', 'Loading documents…')
              : t('legal_review.meetingPanel.documents', '{count} documents', { count: documents.length })}
          </span>
        </div>
        <StatusBadge variant={caseStatusVariant(legalCase.status)} dot>
          {t(`legal_review.cases.status.${legalCase.status}`, legalCase.status)}
        </StatusBadge>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button asChild size="sm" variant="outline">
          <Link href={casePath(legalCase.id)} data-testid="legal-meeting-open-case">
            <ExternalLink className="size-4" aria-hidden="true" />
            {t('legal_review.meetingPanel.openCase', 'Open case')}
          </Link>
        </Button>
        {reviewDocument ? (
          <Button asChild size="sm">
            <Link href={documentPath(reviewDocument.documentId)} data-testid="legal-meeting-open-review">
              <FileSearch className="size-4" aria-hidden="true" />
              {t('legal_review.meetingPanel.openReview', 'Open review')}
            </Link>
          </Button>
        ) : (
          <Button type="button" size="sm" disabled data-testid="legal-meeting-open-review">
            <FileSearch className="size-4" aria-hidden="true" />
            {t('legal_review.meetingPanel.openReview', 'Open review')}
          </Button>
        )}
      </div>
    </div>
  )
}

function LinkCaseChooser({ meetingId, client, onLinked }: { meetingId: string; client: RelatedTo | null; onLinked: () => void }) {
  const t = useT()
  const filters = React.useMemo(() => (client ? { clientCompanyId: client.id } : null), [client])
  const { cases, status } = useLegalCases(filters)
  const [pendingId, setPendingId] = React.useState<string | null>(null)
  const contextId = `legal-review-meeting-link:${meetingId}`
  const { runMutation, retryLastMutation } = useGuardedMutation<{
    formId: string
    resourceKind: string
    resourceId: string
    retryLastMutation: () => Promise<boolean>
  }>({ contextId, blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation') })

  const linkCase = React.useCallback(async (legalCase: LegalCaseItem) => {
    setPendingId(legalCase.id)
    const payload = { id: legalCase.id, sourceInteractionId: meetingId }
    try {
      await runMutation({
        operation: () => withScopedApiRequestHeaders(buildOptimisticLockHeader(legalCase.updatedAt), () =>
          apiCallOrThrow<unknown>(
            LEGAL_CASES_API,
            { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) },
            { errorMessage: t('legal_review.meetingPanel.linkError', 'Could not link the case') },
          ),
        ),
        context: { formId: contextId, resourceKind: 'legal_review.case', resourceId: legalCase.id, retryLastMutation },
        mutationPayload: payload,
      })
      flash(t('legal_review.meetingPanel.linked', 'Case linked to this meeting'), 'success')
      onLinked()
    } catch (error) {
      if (!surfaceRecordConflict(error, t)) {
        const message = error instanceof Error && error.message ? error.message : t('legal_review.meetingPanel.linkError', 'Could not link the case')
        flash(message, 'error')
      }
    } finally {
      setPendingId(null)
    }
  }, [contextId, meetingId, onLinked, retryLastMutation, runMutation, t])

  const candidates = cases.filter((legalCase) => legalCase.sourceInteractionId !== meetingId)
  return (
    <div className="flex flex-col gap-3" data-testid="legal-meeting-link-case">
      <p className="text-sm text-muted-foreground">
        {t('legal_review.meetingPanel.noCase', 'No legal case is linked to this meeting yet.')}
      </p>
      {status === 'loading' && client ? <Spinner size="sm" /> : null}
      {candidates.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {candidates.map((legalCase) => (
            <li key={legalCase.id} className="flex flex-wrap items-center justify-between gap-2">
              <span className="min-w-0 truncate text-sm text-foreground">
                <span className="font-mono text-xs text-muted-foreground">{legalCase.reference}</span> {legalCase.title}
              </span>
              <Button type="button" size="sm" variant="outline" onClick={() => void linkCase(legalCase)} disabled={pendingId !== null}>
                {pendingId === legalCase.id ? <Spinner size="sm" /> : <Link2 className="size-4" aria-hidden="true" />}
                {t('legal_review.meetingPanel.link', 'Link to this meeting')}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div>
        <Button asChild size="sm" variant="outline">
          <Link href={caseCreatePath({ clientCompanyId: client?.id ?? null, sourceInteractionId: meetingId })}>
            <Plus className="size-4" aria-hidden="true" />
            {t('legal_review.meetingPanel.newCase', 'New case from this meeting')}
          </Link>
        </Button>
      </div>
    </div>
  )
}

/**
 * Type-specific panel of the "Legal meeting" calendar event type. Renders the
 * host's default fields (`children`) and, below them, the legal case linked to
 * the meeting (`LegalCase.sourceInteractionId`) with Open case / Open review.
 */
export function LegalMeetingPanel({ values, mode, children }: LegalMeetingPanelProps) {
  const t = useT()
  const meetingId = mode === 'edit' ? readMeetingId(values) : null
  const client = readClientCompany(values)
  const filters = React.useMemo(() => (meetingId ? { sourceInteractionId: meetingId } : null), [meetingId])
  const { cases, status, reload } = useLegalCases(filters)
  const linkedCase = cases[0] ?? null

  return (
    <div className="flex flex-col gap-4">
      {children}
      <section
        className="flex flex-col gap-3 rounded-md border border-border bg-muted/40 p-4"
        aria-label={t('legal_review.meetingPanel.title', 'Legal case')}
        data-testid="legal-meeting-panel"
      >
        <span className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          <Scale className="size-4" aria-hidden="true" />
          {t('legal_review.meetingPanel.title', 'Legal case')}
        </span>
        {!meetingId ? (
          <p className="text-sm text-muted-foreground">
            {t('legal_review.meetingPanel.saveFirst', 'Save the meeting to link it to a legal case.')}
          </p>
        ) : status === 'loading' ? (
          <Spinner size="sm" />
        ) : linkedCase ? (
          <LinkedCaseCard legalCase={linkedCase} />
        ) : (
          <LinkCaseChooser meetingId={meetingId} client={client} onLinked={reload} />
        )}
      </section>
    </div>
  )
}
