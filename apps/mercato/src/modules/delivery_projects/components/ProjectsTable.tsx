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
import { fetchCrudList, deleteCrud } from '@open-mercato/ui/backend/utils/crud'
import { withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader } from '@open-mercato/ui/backend/utils/optimisticLock'
import { surfaceRecordConflict } from '@open-mercato/ui/backend/conflicts'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { PROJECT_STATUSES } from '../data/constants'
import { ProgressSummary, ProjectStatusBadge } from './badges'
import type { ListResponse, ProjectListItem } from './types'

const PAGE_SIZE = 50
const LIST_PATH = 'delivery_projects/projects'
const BASE_HREF = '/backend/delivery-projects'

type Translate = ReturnType<typeof useT>

function buildColumns(t: Translate): ColumnDef<ProjectListItem>[] {
  return [
    {
      accessorKey: 'name',
      header: t('delivery_projects.list.columns.name', 'Project'),
      meta: { priority: 1, truncate: true, maxWidth: '20rem' },
      cell: ({ row }) => <span className="font-medium">{row.original.name}</span>,
    },
    {
      accessorKey: 'customerCompanyName',
      header: t('delivery_projects.list.columns.company', 'Company'),
      enableSorting: false,
      meta: { priority: 2, truncate: true, maxWidth: '16rem' },
      cell: ({ row }) => row.original.customerCompanyName ?? '—',
    },
    {
      accessorKey: 'status',
      header: t('delivery_projects.list.columns.status', 'Status'),
      meta: { priority: 1 },
      cell: ({ row }) => <ProjectStatusBadge status={row.original.status} />,
    },
    {
      id: 'progress',
      header: t('delivery_projects.list.columns.progress', 'Milestones'),
      enableSorting: false,
      meta: { priority: 2 },
      cell: ({ row }) => <ProgressSummary progress={row.original.progress} />,
    },
    {
      accessorKey: 'startDate',
      header: t('delivery_projects.list.columns.startDate', 'Start'),
      meta: { priority: 3 },
      cell: ({ row }) => row.original.startDate ?? '—',
    },
    {
      accessorKey: 'updatedAt',
      header: t('delivery_projects.list.columns.updatedAt', 'Updated'),
      meta: { priority: 4 },
      cell: ({ row }) => (row.original.updatedAt ? new Date(row.original.updatedAt).toLocaleDateString() : '—'),
    },
  ]
}

export default function ProjectsTable() {
  const t = useT()
  const router = useRouter()
  const queryClient = useQueryClient()
  const scopeVersion = useOrganizationScopeVersion()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const [search, setSearch] = React.useState('')
  const [filterValues, setFilterValues] = React.useState<FilterValues>({})
  const [sorting, setSorting] = React.useState<SortingState>([{ id: 'updatedAt', desc: true }])
  const [page, setPage] = React.useState(1)

  const params = React.useMemo(() => {
    const next: Record<string, string> = {
      page: String(page),
      pageSize: String(PAGE_SIZE),
      sortField: sorting[0]?.id ?? 'updatedAt',
      sortDir: sorting[0]?.desc ? 'desc' : 'asc',
    }
    if (search.trim()) next.search = search.trim()
    const status = filterValues.status
    if (typeof status === 'string' && status) next.status = status
    return next
  }, [filterValues, page, search, sorting])

  const { data, isLoading, error } = useQuery<ListResponse<ProjectListItem>>({
    queryKey: ['delivery_projects', 'projects', params, scopeVersion],
    queryFn: async () => fetchCrudList<ProjectListItem>(LIST_PATH, params),
  })

  const columns = React.useMemo(() => buildColumns(t), [t])
  const statusOptions = React.useMemo(
    () => PROJECT_STATUSES.map((status) => ({ value: status, label: t(`delivery_projects.status.${status}`, status) })),
    [t],
  )

  const handleDelete = React.useCallback(async (row: ProjectListItem) => {
    const confirmed = await confirm({
      title: t('delivery_projects.list.confirmDelete', 'Delete project {name}?', { name: row.name }),
      variant: 'destructive',
    })
    if (!confirmed) return
    try {
      await withScopedApiRequestHeaders(buildOptimisticLockHeader(row.updatedAt), () => deleteCrud(LIST_PATH, row.id))
      flash(t('delivery_projects.flash.projectDeleted', 'Project deleted'), 'success')
      await queryClient.invalidateQueries({ queryKey: ['delivery_projects'] })
    } catch (err) {
      if (surfaceRecordConflict(err, t)) {
        await queryClient.invalidateQueries({ queryKey: ['delivery_projects'] })
        return
      }
      flash(err instanceof Error && err.message ? err.message : t('delivery_projects.errors.deleteFailed', 'Failed to delete'), 'error')
    }
  }, [confirm, queryClient, t])

  if (error) return <ErrorMessage label={t('delivery_projects.list.error', 'Failed to load projects')} />

  return (
    <>
      <DataTable<ProjectListItem>
        title={t('delivery_projects.list.title', 'Delivery projects')}
        titleHeadingLevel={1}
        actions={(
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline">
              <Link href={`${BASE_HREF}/templates`}>{t('delivery_projects.list.actions.templates', 'Milestone templates')}</Link>
            </Button>
            <Button asChild>
              <Link href={`${BASE_HREF}/create`}>{t('delivery_projects.list.actions.create', 'New project')}</Link>
            </Button>
          </div>
        )}
        columns={columns}
        data={data?.items ?? []}
        searchValue={search}
        searchPlaceholder={t('delivery_projects.list.searchPlaceholder', 'Search projects by name')}
        onSearchChange={(value) => {
          setSearch(value)
          setPage(1)
        }}
        searchAlign="right"
        filters={[
          { id: 'status', label: t('delivery_projects.list.filters.status', 'Status'), type: 'select', options: statusOptions },
        ]}
        filterValues={filterValues}
        onFiltersApply={(values: FilterValues) => {
          setFilterValues(values)
          setPage(1)
        }}
        onFiltersClear={() => {
          setFilterValues({})
          setPage(1)
        }}
        entityId="delivery_projects:delivery_project"
        sortable
        sorting={sorting}
        onSortingChange={(next) => {
          setSorting(next)
          setPage(1)
        }}
        rowActions={(row) => (
          <RowActions
            items={[
              { id: 'open', label: t('delivery_projects.list.actions.open', 'Open'), href: `${BASE_HREF}/${row.id}` },
              { id: 'edit', label: t('delivery_projects.list.actions.edit', 'Edit'), href: `${BASE_HREF}/${row.id}/edit` },
              {
                id: 'delete',
                label: t('delivery_projects.list.actions.delete', 'Delete'),
                destructive: true,
                onSelect: () => handleDelete(row),
              },
            ]}
          />
        )}
        pagination={{
          page,
          pageSize: PAGE_SIZE,
          total: data?.total ?? 0,
          totalPages: data?.totalPages ?? Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE)),
          totalIsCapped: data?.totalIsCapped === true,
          onPageChange: setPage,
        }}
        isLoading={isLoading}
        onRowClick={(row) => router.push(`${BASE_HREF}/${row.id}`)}
      />
      {ConfirmDialogElement}
    </>
  )
}
