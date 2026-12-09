"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { DataTable } from '@open-mercato/ui/backend/DataTable'
import { RowActions } from '@open-mercato/ui/backend/RowActions'
import { Button } from '@open-mercato/ui/primitives/button'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { Tag } from '@open-mercato/ui/primitives/tag'
import { fetchCrudList, deleteCrud } from '@open-mercato/ui/backend/utils/crud'
import { withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader } from '@open-mercato/ui/backend/utils/optimisticLock'
import { surfaceRecordConflict } from '@open-mercato/ui/backend/conflicts'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { ListResponse, TemplateItemDto, TemplateListItem } from './types'

const LIST_PATH = 'delivery_projects/milestone-templates'
const BASE_HREF = '/backend/delivery-projects/templates'

type Translate = ReturnType<typeof useT>

const VISIBLE_ITEMS = 4

function MilestoneMiniTimeline({ items, t }: { items: TemplateItemDto[]; t: Translate }) {
  if (items.length === 0) {
    return <span className="text-xs text-muted-foreground">{t('delivery_projects.progress.none', 'No milestones')}</span>
  }
  const sorted = [...items].sort((left, right) => left.sequence - right.sequence)
  const visible = sorted.slice(0, VISIBLE_ITEMS)
  const hidden = sorted.length - visible.length
  const summary = sorted
    .map((item) => t('delivery_projects.templates.itemSummary', '{title} (+{days}d)', { title: item.title, days: item.offsetDays }))
    .join(' · ')
  return (
    <ol className="flex flex-wrap items-center gap-y-1.5" aria-label={summary} title={summary}>
      {visible.map((item, index) => (
        <li key={`${item.sequence}-${index}`} className="flex shrink-0 items-center">
          {index > 0 ? <span className="mx-1.5 h-px w-4 shrink-0 bg-border" aria-hidden /> : null}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-background py-0.5 pl-0.5 pr-2">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
              {index + 1}
            </span>
            <span className="max-w-36 truncate text-xs font-medium">{item.title}</span>
            <span className="shrink-0 text-xs text-muted-foreground">
              {t('delivery_projects.templates.offsetShort', '+{days}d', { days: item.offsetDays })}
            </span>
          </span>
        </li>
      ))}
      {hidden > 0 ? (
        <li className="flex shrink-0 items-center">
          <span className="mx-1.5 h-px w-4 shrink-0 bg-border" aria-hidden />
          <Tag variant="neutral">{t('delivery_projects.templates.moreItems', '+{count} more', { count: hidden })}</Tag>
        </li>
      ) : null}
    </ol>
  )
}

function buildColumns(t: Translate): ColumnDef<TemplateListItem>[] {
  return [
    {
      accessorKey: 'name',
      header: t('delivery_projects.templates.columns.name', 'Template'),
      meta: { priority: 1 },
      cell: ({ row }) => (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{row.original.name}</span>
          {row.original.isDefault ? (
            <StatusBadge variant="info">{t('delivery_projects.templates.default', 'Default')}</StatusBadge>
          ) : null}
        </div>
      ),
    },
    {
      id: 'items',
      header: t('delivery_projects.templates.columns.items', 'Milestones'),
      enableSorting: false,
      meta: { priority: 2, truncate: false },
      cell: ({ row }) => <MilestoneMiniTimeline items={row.original.items} t={t} />,
    },
  ]
}

export default function TemplatesTable() {
  const t = useT()
  const router = useRouter()
  const queryClient = useQueryClient()
  const scopeVersion = useOrganizationScopeVersion()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()

  const { data, isLoading, error } = useQuery<ListResponse<TemplateListItem>>({
    queryKey: ['delivery_projects', 'templates', scopeVersion],
    queryFn: async () => fetchCrudList<TemplateListItem>(LIST_PATH, { page: 1, pageSize: 100, sortField: 'name', sortDir: 'asc' }),
  })

  const columns = React.useMemo(() => buildColumns(t), [t])

  const handleDelete = React.useCallback(async (row: TemplateListItem) => {
    const confirmed = await confirm({
      title: t('delivery_projects.templates.confirmDelete', 'Delete template {name}?', { name: row.name }),
      variant: 'destructive',
    })
    if (!confirmed) return
    try {
      await withScopedApiRequestHeaders(buildOptimisticLockHeader(row.updatedAt), () => deleteCrud(LIST_PATH, row.id))
      flash(t('delivery_projects.flash.templateDeleted', 'Template deleted'), 'success')
      await queryClient.invalidateQueries({ queryKey: ['delivery_projects', 'templates'] })
    } catch (err) {
      if (surfaceRecordConflict(err, t)) {
        await queryClient.invalidateQueries({ queryKey: ['delivery_projects', 'templates'] })
        return
      }
      flash(err instanceof Error && err.message ? err.message : t('delivery_projects.errors.deleteFailed', 'Failed to delete'), 'error')
    }
  }, [confirm, queryClient, t])

  if (error) return <ErrorMessage label={t('delivery_projects.templates.error', 'Failed to load templates')} />

  return (
    <>
      <DataTable<TemplateListItem>
        title={t('delivery_projects.templates.title', 'Milestone templates')}
        titleHeadingLevel={1}
        actions={(
          <Button asChild>
            <Link href={`${BASE_HREF}/create`}>{t('delivery_projects.templates.actions.create', 'New template')}</Link>
          </Button>
        )}
        columns={columns}
        data={data?.items ?? []}
        rowActions={(row) => (
          <RowActions
            items={[
              { id: 'edit', label: t('delivery_projects.templates.actions.edit', 'Edit'), href: `${BASE_HREF}/${row.id}` },
              {
                id: 'delete',
                label: t('delivery_projects.templates.actions.delete', 'Delete'),
                destructive: true,
                onSelect: () => handleDelete(row),
              },
            ]}
          />
        )}
        isLoading={isLoading}
        onRowClick={(row) => router.push(`${BASE_HREF}/${row.id}`)}
      />
      {ConfirmDialogElement}
    </>
  )
}
