"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import type { SortingState } from '@tanstack/react-table'
import { Handshake, Mail, MessageSquare, UserPlus, type LucideIcon } from 'lucide-react'
import { DataTable } from '@open-mercato/ui/backend/DataTable'
import { RowActions } from '@open-mercato/ui/backend/RowActions'
import type { FilterValues } from '@open-mercato/ui/backend/FilterBar'
import { Button } from '@open-mercato/ui/primitives/button'
import { Progress } from '@open-mercato/ui/primitives/progress'
import { SimpleTooltip } from '@open-mercato/ui/primitives/tooltip'
import { fetchCrudList, deleteCrud } from '@open-mercato/ui/backend/utils/crud'
import { withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader } from '@open-mercato/ui/backend/utils/optimisticLock'
import { surfaceRecordConflict } from '@open-mercato/ui/backend/conflicts'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { HookListItem } from '../api/hooks/route'
import { HOOK_STATUSES, type HookChannel } from '../data/validators'
import { HookStatusBadge } from './StatusBadges'
import { usePlaybookPermissions } from './usePlaybookFeatures'
import { useStrategyOptions } from './useStrategyOptions'

const PAGE_SIZE = 50
const LIST_PATH = 'bizdev_playbooks/hooks'
const DETAIL_HREF = '/backend/bizdev/hooks'

type ListResponse<T> = { items: T[]; total?: number; totalPages?: number; totalIsCapped?: boolean }
type Translate = ReturnType<typeof useT>

const CHANNEL_ICONS: Record<HookChannel, LucideIcon> = {
  linkedin_connection_note: UserPlus,
  linkedin_dm: MessageSquare,
  email: Mail,
  intro_request: Handshake,
}

function formatFigure(figure: HookListItem['publishedFigures'][number]): string {
  const unit = figure.unit?.trim() ?? ''
  const amount = !unit ? figure.value : unit === '%' ? `${figure.value}${unit}` : `${figure.value} ${unit}`
  return `${amount} · ${figure.label}`
}

function hookSubtitle(hook: HookListItem): string | null {
  const figure = hook.publishedFigures[0]
  if (figure) return formatFigure(figure)
  const text = (hook.caseSummary ?? hook.messageTemplate ?? '').replace(/\s+/g, ' ').trim()
  return text || null
}

function ChannelChips({ channels, t }: { channels: HookChannel[]; t: Translate }) {
  if (!channels.length) return <span className="text-muted-foreground">—</span>
  return (
    <div className="flex items-center gap-1" data-testid="bizdev-hook-channels">
      {channels.map((channel) => {
        const Icon = CHANNEL_ICONS[channel]
        const label = t(`bizdev_playbooks.channels.${channel}`, channel)
        return (
          <SimpleTooltip key={channel} content={label}>
            <span
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-md border border-border bg-muted/40 text-muted-foreground"
              aria-label={label}
              role="img"
            >
              <Icon className="size-3.5" aria-hidden />
            </span>
          </SimpleTooltip>
        )
      })}
    </div>
  )
}

function PriorityMeter({ priority, max }: { priority: number; max: number }) {
  return (
    <div className="flex items-center gap-2">
      <span className="w-7 text-right text-sm font-medium tabular-nums">{priority}</span>
      <Progress className="w-12" size="md" value={Math.max(0, priority)} max={Math.max(1, max)} aria-hidden />
    </div>
  )
}

function buildColumns(t: Translate, strategyLabels: Map<string, string>, maxPriority: number): ColumnDef<HookListItem>[] {
  return [
    {
      accessorKey: 'title',
      header: t('bizdev_playbooks.hooks.columns.title', 'Hook'),
      meta: { priority: 1, truncate: true, maxWidth: '20rem' },
      cell: ({ row }) => {
        const subtitle = hookSubtitle(row.original)
        return (
          <div className="min-w-0">
            <div className="truncate font-medium">{row.original.title}</div>
            {subtitle ? <div className="truncate text-xs text-muted-foreground">{subtitle}</div> : null}
          </div>
        )
      },
    },
    {
      accessorKey: 'status',
      header: t('bizdev_playbooks.hooks.columns.status', 'Status'),
      meta: { priority: 1 },
      cell: ({ row }) => <HookStatusBadge status={row.original.status} />,
    },
    {
      id: 'strategy',
      header: t('bizdev_playbooks.hooks.columns.strategy', 'Strategy'),
      enableSorting: false,
      meta: { priority: 3, truncate: true, maxWidth: '14rem' },
      cell: ({ row }) =>
        row.original.strategyId
          ? strategyLabels.get(row.original.strategyId) ?? '—'
          : <span className="text-muted-foreground">{t('bizdev_playbooks.hooks.global', 'Global')}</span>,
    },
    {
      id: 'channels',
      header: t('bizdev_playbooks.hooks.columns.channels', 'Channels'),
      enableSorting: false,
      meta: { priority: 4 },
      cell: ({ row }) => <ChannelChips channels={row.original.channels} t={t} />,
    },
    {
      id: 'figures',
      header: t('bizdev_playbooks.hooks.columns.figures', 'Figures'),
      enableSorting: false,
      meta: { priority: 4 },
      cell: ({ row }) => (
        <span className={row.original.publishedFigures.length ? 'tabular-nums' : 'tabular-nums text-muted-foreground'}>
          {String(row.original.publishedFigures.length)}
        </span>
      ),
    },
    {
      accessorKey: 'priority',
      header: t('bizdev_playbooks.hooks.columns.priority', 'Priority'),
      meta: { priority: 3 },
      cell: ({ row }) => <PriorityMeter priority={row.original.priority} max={maxPriority} />,
    },
  ]
}

export default function HooksTable() {
  const t = useT()
  const router = useRouter()
  const queryClient = useQueryClient()
  const scopeVersion = useOrganizationScopeVersion()
  const permissions = usePlaybookPermissions()
  const { options: strategyOptions } = useStrategyOptions()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const [search, setSearch] = React.useState('')
  const [filterValues, setFilterValues] = React.useState<FilterValues>({})
  const [sorting, setSorting] = React.useState<SortingState>([{ id: 'priority', desc: true }])
  const [page, setPage] = React.useState(1)

  const params = React.useMemo(() => {
    const next: Record<string, string> = {
      page: String(page),
      pageSize: String(PAGE_SIZE),
      sortField: sorting[0]?.id ?? 'priority',
      sortDir: sorting[0]?.desc ? 'desc' : 'asc',
    }
    if (search.trim()) next.q = search.trim()
    const status = filterValues.status
    if (typeof status === 'string' && status) next.status = status
    const strategyId = filterValues.strategyId
    if (typeof strategyId === 'string' && strategyId) next.strategyId = strategyId
    return next
  }, [filterValues, page, search, sorting])

  const { data, isLoading, error } = useQuery<ListResponse<HookListItem>>({
    queryKey: ['bizdev_playbooks', 'hooks', params, scopeVersion],
    queryFn: async () => fetchCrudList<HookListItem>(LIST_PATH, params),
  })

  const strategyLabels = React.useMemo(
    () => new Map(strategyOptions.map((option) => [option.value, option.label])),
    [strategyOptions],
  )
  const maxPriority = React.useMemo(
    () => (data?.items ?? []).reduce((highest, hook) => Math.max(highest, hook.priority), 0),
    [data?.items],
  )
  const columns = React.useMemo(() => buildColumns(t, strategyLabels, maxPriority), [maxPriority, strategyLabels, t])
  const statusOptions = React.useMemo(
    () => HOOK_STATUSES.map((status) => ({ value: status, label: t(`bizdev_playbooks.hookStatus.${status}`, status) })),
    [t],
  )

  const handleDelete = React.useCallback(async (row: HookListItem) => {
    const confirmed = await confirm({
      title: t('bizdev_playbooks.hooks.confirmDelete', 'Delete hook {title}?', { title: row.title }),
      variant: 'destructive',
    })
    if (!confirmed) return
    try {
      await withScopedApiRequestHeaders(buildOptimisticLockHeader(row.updatedAt), () => deleteCrud(LIST_PATH, row.id))
      flash(t('bizdev_playbooks.hooks.flash.deleted', 'Hook deleted'), 'success')
      await queryClient.invalidateQueries({ queryKey: ['bizdev_playbooks', 'hooks'] })
    } catch (err) {
      if (surfaceRecordConflict(err, t)) {
        await queryClient.invalidateQueries({ queryKey: ['bizdev_playbooks', 'hooks'] })
        return
      }
      flash(err instanceof Error && err.message ? err.message : t('bizdev_playbooks.hooks.errors.delete', 'Failed to delete the hook'), 'error')
    }
  }, [confirm, queryClient, t])

  if (error) return <ErrorMessage label={t('bizdev_playbooks.hooks.errors.load', 'Failed to load hooks')} />

  return (
    <>
      <DataTable<HookListItem>
        title={t('bizdev_playbooks.hooks.title', 'Hook library')}
        titleHeadingLevel={1}
        actions={permissions.canManageHooks ? (
          <Button asChild>
            <Link href={`${DETAIL_HREF}/create`}>{t('bizdev_playbooks.hooks.actions.create', 'New hook')}</Link>
          </Button>
        ) : null}
        columns={columns}
        data={data?.items ?? []}
        searchValue={search}
        searchPlaceholder={t('bizdev_playbooks.hooks.searchPlaceholder', 'Search hooks')}
        onSearchChange={(value) => {
          setSearch(value)
          setPage(1)
        }}
        searchAlign="right"
        filters={[
          { id: 'status', label: t('bizdev_playbooks.hooks.filters.status', 'Status'), type: 'select', options: statusOptions },
          { id: 'strategyId', label: t('bizdev_playbooks.hooks.filters.strategy', 'Strategy'), type: 'select', options: strategyOptions },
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
        entityId="bizdev_playbooks:bizdev_hook"
        sortable
        sorting={sorting}
        onSortingChange={(next) => {
          setSorting(next)
          setPage(1)
        }}
        rowActions={(row) => (
          <RowActions
            items={[
              { id: 'edit', label: t('bizdev_playbooks.actions.open', 'Open'), href: `${DETAIL_HREF}/${row.id}` },
              ...(permissions.canManageHooks && row.status !== 'live'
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
