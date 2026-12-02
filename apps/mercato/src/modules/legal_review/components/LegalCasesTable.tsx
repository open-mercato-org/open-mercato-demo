"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import type { SortingState } from '@tanstack/react-table'
import { DataTable } from '@open-mercato/ui/backend/DataTable'
import { RowActions } from '@open-mercato/ui/backend/RowActions'
import type { FilterValues } from '@open-mercato/ui/backend/FilterBar'
import { Button } from '@open-mercato/ui/primitives/button'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { deleteCrud, fetchCrudList } from '@open-mercato/ui/backend/utils/crud'
import { withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader } from '@open-mercato/ui/backend/utils/optimisticLock'
import { surfaceRecordConflict } from '@open-mercato/ui/backend/conflicts'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { formatDateTime } from '@open-mercato/shared/lib/time'
import { LEGAL_CASE_STATUSES, type LegalCaseItem } from '../data/validators'
import { caseCreatePath, caseEditPath, casePath, caseStatusVariant, companyPath } from '../lib/caseClient'

const PAGE_SIZE = 50

type CasesResponse = { items: LegalCaseItem[]; total: number; totalPages: number }

export default function LegalCasesTable() {
  const t = useT()
  const router = useRouter()
  const queryClient = useQueryClient()
  const scopeVersion = useOrganizationScopeVersion()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const [search, setSearch] = React.useState('')
  const [filters, setFilters] = React.useState<FilterValues>({})
  const [sorting, setSorting] = React.useState<SortingState>([{ id: 'createdAt', desc: true }])
  const [page, setPage] = React.useState(1)

  const params = React.useMemo(() => {
    const next: Record<string, string> = {
      page: String(page),
      pageSize: String(PAGE_SIZE),
      sortField: sorting[0]?.id ?? 'createdAt',
      sortDir: sorting[0]?.desc ? 'desc' : 'asc',
    }
    if (search.trim()) next.search = search.trim()
    if (typeof filters.status === 'string' && filters.status) next.status = filters.status
    return next
  }, [filters, page, search, sorting])

  const { data, isLoading, error } = useQuery<CasesResponse>({
    queryKey: ['legal_review.cases', params, scopeVersion],
    queryFn: () => fetchCrudList<LegalCaseItem>('legal_review/cases', params),
  })

  const columns = React.useMemo<ColumnDef<LegalCaseItem>[]>(() => [
    {
      accessorKey: 'reference',
      header: t('legal_review.cases.fields.reference', 'Reference'),
      meta: { priority: 1 },
      cell: ({ row }) => <span className="font-mono text-sm">{row.original.reference}</span>,
    },
    { accessorKey: 'title', header: t('legal_review.cases.fields.title', 'Title'), meta: { priority: 1 } },
    {
      accessorKey: 'clientName',
      header: t('legal_review.cases.fields.client', 'Client'),
      meta: { priority: 2 },
      cell: ({ row }) => (
        <Link
          href={companyPath(row.original.clientCompanyId)}
          className="text-primary hover:underline"
          onClick={(event) => event.stopPropagation()}
        >
          {row.original.clientName}
        </Link>
      ),
    },
    {
      accessorKey: 'responsibleLabel',
      header: t('legal_review.cases.fields.lawyer', 'Responsible lawyer'),
      enableSorting: false,
      meta: { priority: 3 },
      cell: ({ row }) => row.original.responsibleLabel ?? <span className="text-muted-foreground">—</span>,
    },
    {
      accessorKey: 'practiceArea',
      header: t('legal_review.cases.fields.practiceArea', 'Practice area'),
      enableSorting: false,
      meta: { priority: 4 },
      cell: ({ row }) => t(`legal_review.cases.practiceArea.${row.original.practiceArea}`, row.original.practiceArea),
    },
    {
      accessorKey: 'dueAt',
      header: t('legal_review.cases.fields.dueAt', 'Due date'),
      meta: { priority: 3 },
      cell: ({ row }) => (row.original.dueAt ? formatDateTime(row.original.dueAt) : <span className="text-muted-foreground">—</span>),
    },
    {
      accessorKey: 'status',
      header: t('legal_review.cases.fields.status', 'Status'),
      meta: { priority: 2 },
      cell: ({ row }) => (
        <StatusBadge variant={caseStatusVariant(row.original.status)} dot>
          {t(`legal_review.cases.status.${row.original.status}`, row.original.status)}
        </StatusBadge>
      ),
    },
  ], [t])

  if (error) return <ErrorMessage label={t('legal_review.cases.errors.loadList', 'Could not load legal cases.')} />

  return (
    <>
      <DataTable<LegalCaseItem>
        title={t('legal_review.cases.list.title', 'Legal cases')}
        titleHeadingLevel={1}
        actions={(
          <Button asChild>
            <Link href={caseCreatePath()}>{t('legal_review.cases.actions.create', 'New case')}</Link>
          </Button>
        )}
        columns={columns}
        data={data?.items ?? []}
        searchValue={search}
        onSearchChange={(value) => {
          setSearch(value)
          setPage(1)
        }}
        searchAlign="right"
        filters={[
          {
            id: 'status',
            label: t('legal_review.cases.fields.status', 'Status'),
            type: 'select',
            options: LEGAL_CASE_STATUSES.map((status) => ({ value: status, label: t(`legal_review.cases.status.${status}`, status) })),
          },
        ]}
        filterValues={filters}
        onFiltersApply={(values: FilterValues) => {
          setFilters(values)
          setPage(1)
        }}
        onFiltersClear={() => {
          setFilters({})
          setPage(1)
        }}
        sortable
        sorting={sorting}
        onSortingChange={(next: SortingState) => {
          setSorting(next)
          setPage(1)
        }}
        rowActions={(row) => (
          <RowActions
            items={[
              { id: 'open', label: t('legal_review.cases.actions.open', 'Open case'), href: casePath(row.id) },
              { id: 'edit', label: t('legal_review.cases.actions.edit', 'Edit'), href: caseEditPath(row.id) },
              {
                id: 'delete',
                label: t('legal_review.cases.actions.delete', 'Delete'),
                destructive: true,
                onSelect: async () => {
                  const confirmed = await confirm({
                    title: t('legal_review.cases.confirm.delete', 'Delete this legal case?'),
                    variant: 'destructive',
                  })
                  if (!confirmed) return
                  try {
                    await withScopedApiRequestHeaders(buildOptimisticLockHeader(row.updatedAt), () =>
                      deleteCrud('legal_review/cases', row.id),
                    )
                    flash(t('legal_review.cases.flash.deleted', 'Legal case deleted'), 'success')
                  } catch (err) {
                    if (!surfaceRecordConflict(err, t)) {
                      flash(t('legal_review.cases.errors.delete', 'Could not delete the legal case.'), 'error')
                    }
                  } finally {
                    void queryClient.invalidateQueries({ queryKey: ['legal_review.cases'] })
                  }
                },
              },
            ]}
          />
        )}
        pagination={{
          page,
          pageSize: PAGE_SIZE,
          total: data?.total ?? 0,
          totalPages: data?.totalPages ?? 0,
          onPageChange: setPage,
        }}
        isLoading={isLoading}
        onRowClick={(row) => router.push(casePath(row.id))}
      />
      {ConfirmDialogElement}
    </>
  )
}
