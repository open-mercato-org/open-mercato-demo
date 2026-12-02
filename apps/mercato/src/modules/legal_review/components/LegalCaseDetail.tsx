"use client"

import * as React from 'react'
import Link from 'next/link'
import { CalendarClock, FileText, Plus, Scale, Sparkles } from 'lucide-react'
import { PageHeader } from '@open-mercato/ui/backend/Page'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { formatDateTime } from '@open-mercato/shared/lib/time'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { LegalCaseDocumentItem } from '../data/validators'
import {
  CALENDAR_PATH,
  LEGAL_CASES_PATH,
  caseEditPath,
  caseStatusVariant,
  companyPath,
  documentPath,
  matterStageVariant,
} from '../lib/caseClient'
import { AttachDocumentDialog } from './AttachDocumentDialog'
import { useCaseDocuments, useLegalCases, useRunCaseReview } from './useCaseData'

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="text-sm text-foreground">{children}</dd>
    </div>
  )
}

function FindingCounts({ document }: { document: LegalCaseDocumentItem }) {
  const t = useT()
  if (!document.reviewedAt) {
    return <span className="text-sm text-muted-foreground">{t('legal_review.cases.documents.notReviewed', 'Not reviewed yet')}</span>
  }
  const { blocking, warning, info } = document.openFindings
  return (
    <div className="flex flex-wrap items-center gap-1.5" data-testid="legal-case-document-findings">
      <StatusBadge variant={blocking > 0 ? 'error' : 'neutral'}>
        {t('legal_review.cases.documents.blocking', '{count} blocking', { count: blocking })}
      </StatusBadge>
      <StatusBadge variant={warning > 0 ? 'warning' : 'neutral'}>
        {t('legal_review.cases.documents.warning', '{count} warnings', { count: warning })}
      </StatusBadge>
      <StatusBadge variant="neutral">
        {t('legal_review.cases.documents.info', '{count} info', { count: info })}
      </StatusBadge>
      {document.decidedFindings > 0 ? (
        <span className="text-xs text-muted-foreground">
          {t('legal_review.cases.documents.decided', '{count} decided', { count: document.decidedFindings })}
        </span>
      ) : null}
    </div>
  )
}

export function LegalCaseDetail({ id }: { id: string }) {
  const t = useT()
  const caseFilter = React.useMemo(() => ({ id }), [id])
  const { cases, status: caseStatus } = useLegalCases(caseFilter)
  const { documents, meeting, status: documentsStatus, reload } = useCaseDocuments(id)
  const { runReview, pendingMatterId } = useRunCaseReview(`legal-review-case:${id}`)
  const [attachOpen, setAttachOpen] = React.useState(false)
  const legalCase = cases[0] ?? null

  if (caseStatus === 'loading') return <LoadingMessage label={t('legal_review.cases.loading', 'Loading legal case…')} />
  if (caseStatus === 'error') return <ErrorMessage label={t('legal_review.cases.errors.load', 'Could not load the legal case.')} />
  if (!legalCase) {
    return (
      <RecordNotFoundState
        label={t('legal_review.cases.errors.notFound', 'Legal case not found.')}
        backHref={LEGAL_CASES_PATH}
        backLabel={t('legal_review.cases.actions.backToList', 'Back to legal cases')}
      />
    )
  }

  const meetingDate = meeting?.scheduledAt ? formatDateTime(meeting.scheduledAt) : null

  return (
    <div className="flex flex-col gap-6" data-testid="legal-case-detail">
      <PageHeader
        title={legalCase.title}
        description={`${legalCase.reference} · ${legalCase.clientName}`}
        leading={<Scale className="size-6 text-muted-foreground" aria-hidden="true" />}
        titleAction={(
          <StatusBadge variant={caseStatusVariant(legalCase.status)} dot>
            {t(`legal_review.cases.status.${legalCase.status}`, legalCase.status)}
          </StatusBadge>
        )}
        actions={(
          <>
            <Button asChild variant="outline">
              <Link href={LEGAL_CASES_PATH}>{t('legal_review.cases.actions.backToList', 'Back to legal cases')}</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={caseEditPath(legalCase.id)}>{t('legal_review.cases.actions.edit', 'Edit')}</Link>
            </Button>
          </>
        )}
      />

      <section className="grid gap-6 rounded-lg border border-border bg-card p-6 lg:grid-cols-3" aria-label={t('legal_review.cases.groups.case', 'Case')}>
        <dl className="grid gap-4 sm:grid-cols-2 lg:col-span-2">
          <Field label={t('legal_review.cases.fields.client', 'Client')}>
            <Link href={companyPath(legalCase.clientCompanyId)} className="font-medium text-primary hover:underline" data-testid="legal-case-client-link">
              {legalCase.clientName}
            </Link>
          </Field>
          <Field label={t('legal_review.cases.fields.lawyer', 'Responsible lawyer')}>
            {legalCase.responsibleLabel ?? t('legal_review.header.unassigned', 'Unassigned')}
          </Field>
          <Field label={t('legal_review.cases.fields.practiceArea', 'Practice area')}>
            {t(`legal_review.cases.practiceArea.${legalCase.practiceArea}`, legalCase.practiceArea)}
          </Field>
          <Field label={t('legal_review.cases.fields.dueAt', 'Due date')}>
            {legalCase.dueAt ? formatDateTime(legalCase.dueAt) : t('legal_review.cases.noDueDate', 'No due date')}
          </Field>
          <Field label={t('legal_review.cases.fields.reference', 'Reference')}>
            <span className="font-mono">{legalCase.reference}</span>
          </Field>
          <div className="sm:col-span-2">
            <Field label={t('legal_review.cases.fields.description', 'Description')}>
              <p className="whitespace-pre-line text-sm text-foreground">
                {legalCase.description ?? t('legal_review.cases.noDescription', 'No description')}
              </p>
            </Field>
          </div>
        </dl>
        <div className="flex flex-col gap-2 rounded-md border border-border bg-muted/40 p-4" data-testid="legal-case-meeting">
          <span className="inline-flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
            <CalendarClock className="size-4" aria-hidden="true" />
            {t('legal_review.cases.meeting.title', 'Source meeting')}
          </span>
          {meeting ? (
            <>
              <span className="text-sm font-medium text-foreground">{meeting.title ?? t('legal_review.cases.meeting.untitled', 'Meeting')}</span>
              {meetingDate ? <span className="text-sm text-muted-foreground">{meetingDate}</span> : null}
              <Link href={CALENDAR_PATH} className="text-sm text-primary hover:underline">
                {t('legal_review.cases.meeting.open', 'Open calendar')}
              </Link>
            </>
          ) : (
            <span className="text-sm text-muted-foreground">
              {legalCase.sourceInteractionId
                ? t('legal_review.cases.meeting.hidden', 'Linked meeting is not visible to you')
                : t('legal_review.cases.meeting.none', 'No meeting linked')}
            </span>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-3" aria-label={t('legal_review.cases.documents.title', 'Documents')}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold text-foreground">{t('legal_review.cases.documents.title', 'Documents')}</h2>
          <Button type="button" variant="outline" size="sm" onClick={() => setAttachOpen(true)} data-testid="legal-case-attach-button">
            <Plus className="size-4" aria-hidden="true" />
            {t('legal_review.cases.attach.title', 'Attach document')}
          </Button>
        </div>
        {documentsStatus === 'loading' ? <LoadingMessage label={t('legal_review.cases.documents.loading', 'Loading documents…')} /> : null}
        {documentsStatus === 'error' ? <ErrorMessage label={t('legal_review.cases.documents.error', 'Could not load the case documents.')} /> : null}
        {documentsStatus === 'ready' && documents.length === 0 ? (
          <EmptyState
            title={t('legal_review.cases.documents.emptyTitle', 'No documents yet')}
            description={t('legal_review.cases.documents.emptyDescription', 'Attach the agreements that need a legal review.')}
          />
        ) : null}
        {documentsStatus === 'ready' && documents.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm" data-testid="legal-case-documents">
              <thead className="bg-muted/40 text-left text-xs uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-2 font-medium">{t('legal_review.cases.documents.document', 'Document')}</th>
                  <th className="px-4 py-2 font-medium">{t('legal_review.cases.documents.stage', 'Stage')}</th>
                  <th className="px-4 py-2 font-medium">{t('legal_review.cases.documents.findings', 'Open findings')}</th>
                  <th className="px-4 py-2 text-right font-medium">{t('legal_review.cases.documents.actions', 'Actions')}</th>
                </tr>
              </thead>
              <tbody>
                {documents.map((document) => (
                  <tr key={document.matterId} className="border-t border-border" data-testid="legal-case-document-row">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <FileText className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <div className="flex min-w-0 flex-col">
                          <span className="truncate font-medium text-foreground">
                            {document.documentTitle ?? t('legal_review.cases.documents.untitled', 'Untitled document')}
                          </span>
                          <span className="font-mono text-xs text-muted-foreground">{document.reference}</span>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge variant={matterStageVariant(document.stage)} dot>
                        {t(`legal_review.stage.${document.stage}`, document.stage)}
                      </StatusBadge>
                    </td>
                    <td className="px-4 py-3"><FindingCounts document={document} /></td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap justify-end gap-2">
                        <Button asChild size="sm" variant="outline">
                          <Link href={documentPath(document.documentId)} data-testid="legal-case-open-review">
                            {t('legal_review.cases.actions.openReview', 'Open review')}
                          </Link>
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => void runReview(document)}
                          disabled={pendingMatterId !== null}
                          data-testid="legal-case-run-review"
                        >
                          {pendingMatterId === document.matterId ? <Spinner size="sm" /> : <Sparkles className="size-4" aria-hidden="true" />}
                          {document.stage === 'requested'
                            ? t('legal_review.cases.actions.runReview', 'Run AI review')
                            : t('legal_review.cases.actions.rerunReview', 'Re-run AI review')}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      <AttachDocumentDialog caseId={legalCase.id} open={attachOpen} onOpenChange={setAttachOpen} onAttached={reload} />
    </div>
  )
}
