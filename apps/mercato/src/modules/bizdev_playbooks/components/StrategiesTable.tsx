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
import type { StrategyListItem } from '../api/strategies/route'
import { STRATEGY_STATUSES } from '../data/validators'
import { StrategyStatusBadge, VersionStatusBadge } from './StatusBadges'
import { usePlaybookPermissions } from './usePlaybookFeatures'

const PAGE_SIZE = 50
const LIST_PATH = 'bizdev_playbooks/strategies'
const DETAIL_HREF = '/backend/bizdev/strategies'

type ListResponse<T> = { items: T[]; total?: number; totalPages?: number; totalIsCapped?: boolean }
type Translate = ReturnType<typeof useT>

function buildColumns(t: Translate): ColumnDef<StrategyListItem>[] {
  return [
    {
      accessorKey: 'name',
      header: t('bizdev_playbooks.strategies.columns.name', 'Strategy'),
      meta: { priority: 1, truncate: true, maxWidth: '24rem' },
      cell: ({ row }) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{row.original.name}</div>
          {row.original.description ? (
            <div className="truncate text-xs text-muted-foreground">{row.original.description}</div>
          ) : null}
        </div>
      ),
    },
    {
      id: 'currentVersion',
      header: t('bizdev_playbooks.strategies.columns.currentVersion', 'Current version'),
      enableSorting: false,
      meta: { priority: 2 },
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-2">
          <span>
            {row.original.currentVersionNumber
              ? t('bizdev_playbooks.version.label', 'v{number}', { number: row.original.currentVersionNumber })
              : t('bizdev_playbooks.strategies.noPublishedVersion', 'Not published')}
          </span>
          {row.original.draftVersionNumber ? <VersionStatusBadge status="draft" /> : null}
        </div>
      ),
    },
    {
      accessorKey: 'status',
      header: t('bizdev_playbooks.strategies.columns.status', 'Status'),
      meta: { priority: 2 },
      cell: ({ row }) => <StrategyStatusBadge status={row.original.status} />,
    },
    {
      accessorKey: 'updatedAt',
      header: t('bizdev_playbooks.strategies.columns.updatedAt', 'Updated'),
      meta: { priority: 4 },
      cell: ({ row }) => (row.original.updatedAt ? new Date(row.original.updatedAt).toLocaleDateString() : '—'),
    },
  ]
}

export default function StrategiesTable() {
  const t = useT()
  const router = useRouter()
  const queryClient = useQueryClient()
  const scopeVersion = useOrganizationScopeVersion()
  const permissions = usePlaybookPermissions()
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
    if (search.trim()) next.q = search.trim()
    const status = filterValues.status
    if (typeof status === 'string' && status) next.status = status
    return next
  }, [filterValues, page, search, sorting])

  const { data, isLoading, error } = useQuery<ListResponse<StrategyListItem>>({
    queryKey: ['bizdev_playbooks', 'strategies', params, scopeVersion],
    queryFn: async () => fetchCrudList<StrategyListItem>(LIST_PATH, params),
  })

  const columns = React.useMemo(() => buildColumns(t), [t])
  const statusOptions = React.useMemo(
    () => STRATEGY_STATUSES.map((status) => ({ value: status, label: t(`bizdev_playbooks.strategyStatus.${status}`, status) })),
    [t],
  )

  const handleDelete = React.useCallback(async (row: StrategyListItem) => {
    const confirmed = await confirm({
      title: t('bizdev_playbooks.strategies.confirmDelete', 'Delete strategy {name}?', { name: row.name }),
      variant: 'destructive',
    })
    if (!confirmed) return
    try {
      await withScopedApiRequestHeaders(buildOptimisticLockHeader(row.updatedAt), () => deleteCrud(LIST_PATH, row.id))
      flash(t('bizdev_playbooks.strategies.flash.deleted', 'Strategy deleted'), 'success')
      await queryClient.invalidateQueries({ queryKey: ['bizdev_playbooks', 'strategies'] })
    } catch (err) {
      if (surfaceRecordConflict(err, t)) {
        await queryClient.invalidateQueries({ queryKey: ['bizdev_playbooks', 'strategies'] })
        return
      }
      flash(err instanceof Error && err.message ? err.message : t('bizdev_playbooks.strategies.errors.delete', 'Failed to delete the strategy'), 'error')
    }
  }, [confirm, queryClient, t])

  if (error) return <ErrorMessage label={t('bizdev_playbooks.strategies.errors.load', 'Failed to load strategies')} />

  return (
    <>
      <DataTable<StrategyListItem>
        title={t('bizdev_playbooks.strategies.title', 'Strategies')}
        titleHeadingLevel={1}
        actions={permissions.canManageStrategies ? (
          <Button asChild>
            <Link href={`${DETAIL_HREF}/create`}>{t('bizdev_playbooks.strategies.actions.create', 'New strategy')}</Link>
          </Button>
        ) : null}
        columns={columns}
        data={data?.items ?? []}
        searchValue={search}
        searchPlaceholder={t('bizdev_playbooks.strategies.searchPlaceholder', 'Search strategies')}
        onSearchChange={(value) => {
          setSearch(value)
          setPage(1)
        }}
        searchAlign="right"
        filters={[{ id: 'status', label: t('bizdev_playbooks.strategies.filters.status', 'Status'), type: 'select', options: statusOptions }]}
        filterValues={filterValues}
        onFiltersApply={(values: FilterValues) => {
          setFilterValues(values)
          setPage(1)
        }}
        onFiltersClear={() => {
          setFilterValues({})
          setPage(1)
        }}
        entityId="bizdev_playbooks:bizdev_strategy"
        sortable
        sorting={sorting}
        onSortingChange={(next) => {
          setSorting(next)
          setPage(1)
        }}
        rowActions={(row) => (
          <RowActions
            items={[
              { id: 'open', label: t('bizdev_playbooks.actions.open', 'Open'), href: `${DETAIL_HREF}/${row.id}` },
              ...(permissions.canManageStrategies
                ? [{ id: 'delete', label: t('bizdev_playbooks.actions.delete', 'Delete'), destructive: true, onSelect: () => handleDelete(row) }]
                : []),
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
        onRowClick={(row) => router.push(`${DETAIL_HREF}/${row.id}`)}
      />
      {ConfirmDialogElement}
    </>
  )
}
