"use client"

import * as React from 'react'
import Link from 'next/link'
import { Plus, Scale } from 'lucide-react'
import { Button } from '@open-mercato/ui/primitives/button'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { formatDateTime } from '@open-mercato/shared/lib/time'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { caseCreatePath, casePath, caseStatusVariant } from '../../../lib/caseClient'
import { useLegalCases } from '../../../components/useCaseData'

export type CompanyCasesContext = { resourceKind?: string; resourceId?: string }

export function readCompanyIdFromContext(context: unknown): string | null {
  if (!context || typeof context !== 'object') return null
  const record = context as CompanyCasesContext
  if (record.resourceKind !== 'customers.company') return null
  return typeof record.resourceId === 'string' && record.resourceId.trim() ? record.resourceId : null
}

export default function CompanyCasesTab({ context }: InjectionWidgetComponentProps<CompanyCasesContext, unknown>) {
  const t = useT()
  const companyId = readCompanyIdFromContext(context)
  const filters = React.useMemo(() => (companyId ? { clientCompanyId: companyId } : null), [companyId])
  const { cases, status } = useLegalCases(filters)
  if (!companyId) return null

  return (
    <section className="flex flex-col gap-3" data-testid="legal-review-company-cases">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="inline-flex items-center gap-2 text-base font-semibold text-foreground">
          <Scale className="size-4" aria-hidden="true" />
          {t('legal_review.cases.companyTab.title', 'Legal cases')}
        </h3>
        <Button asChild size="sm" variant="outline">
          <Link href={caseCreatePath({ clientCompanyId: companyId })}>
            <Plus className="size-4" aria-hidden="true" />
            {t('legal_review.cases.actions.create', 'New case')}
          </Link>
        </Button>
      </div>
      {status === 'loading' ? <LoadingMessage label={t('legal_review.cases.loadingList', 'Loading legal cases…')} /> : null}
      {status === 'error' ? <ErrorMessage label={t('legal_review.cases.errors.loadList', 'Could not load legal cases.')} /> : null}
      {status === 'ready' && cases.length === 0 ? (
        <EmptyState
          title={t('legal_review.cases.companyTab.emptyTitle', 'No legal cases')}
          description={t('legal_review.cases.companyTab.emptyDescription', 'Open a case when this client needs legal work.')}
        />
      ) : null}
      {status === 'ready' && cases.length > 0 ? (
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {cases.map((legalCase) => (
            <li key={legalCase.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3" data-testid="legal-review-company-case">
              <div className="flex min-w-0 flex-col">
                <Link href={casePath(legalCase.id)} className="truncate font-medium text-primary hover:underline">
                  {legalCase.title}
                </Link>
                <span className="text-xs text-muted-foreground">
                  <span className="font-mono">{legalCase.reference}</span>
                  {legalCase.responsibleLabel ? ` · ${legalCase.responsibleLabel}` : ''}
                  {legalCase.dueAt
                    ? ` · ${t('legal_review.cases.companyTab.due', 'due {date}', { date: formatDateTime(legalCase.dueAt) ?? '' })}`
                    : ''}
                </span>
              </div>
              <StatusBadge variant={caseStatusVariant(legalCase.status)} dot>
                {t(`legal_review.cases.status.${legalCase.status}`, legalCase.status)}
              </StatusBadge>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  )
}
