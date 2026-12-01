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
import { fetchCrudList, deleteCrud } from '@open-mercato/ui/backend/utils/crud'
import { withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader } from '@open-mercato/ui/backend/utils/optimisticLock'
import { surfaceRecordConflict } from '@open-mercato/ui/backend/conflicts'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { ListResponse, TemplateListItem } from './types'

const LIST_PATH = 'delivery_projects/milestone-templates'
const BASE_HREF = '/backend/delivery-projects/templates'

type Translate = ReturnType<typeof useT>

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
      meta: { priority: 2, truncate: true, maxWidth: '32rem' },
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">
          {row.original.items.map((item) => t('delivery_projects.templates.itemSummary', '{title} (+{days}d)', { title: item.title, days: item.offsetDays })).join(' · ')}
        </span>
      ),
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
