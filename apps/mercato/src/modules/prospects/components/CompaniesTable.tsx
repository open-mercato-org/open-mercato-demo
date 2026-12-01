"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { DataTable } from '@open-mercato/ui/backend/DataTable'
import { RowActions } from '@open-mercato/ui/backend/RowActions'
import type { FilterValues } from '@open-mercato/ui/backend/FilterBar'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { COMPANY_SOURCES, PROSPECTS_FEATURES } from '../data/constants'
import { fetchProspectsList, loadStrategyOptions } from './api'
import { AddCompanyDialog, ImportCompaniesDialog } from './EntryDialogs'
import { useProspectsAccess } from './useProspectsAccess'
import type { ListResponse, ProfileItem, StrategyOption } from './types'

const PAGE_SIZE = 25

export function CompaniesTable() {
  const t = useT()
  const router = useRouter()
  const access = useProspectsAccess()
  const scopeVersion = useOrganizationScopeVersion()
  const [page, setPage] = React.useState(1)
  const [filterValues, setFilterValues] = React.useState<FilterValues>({})
  const [data, setData] = React.useState<ListResponse<ProfileItem> | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [reloadKey, setReloadKey] = React.useState(0)
  const [strategies, setStrategies] = React.useState<StrategyOption[]>([])
  const [dialog, setDialog] = React.useState<'add' | 'import' | null>(null)

  React.useEffect(() => {
    let cancelled = false
    loadStrategyOptions().then((options) => {
      if (!cancelled) setStrategies(options)
    })
    return () => {
      cancelled = true
    }
  }, [scopeVersion])

  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    const params: Record<string, string> = { page: String(page), pageSize: String(PAGE_SIZE), sortField: 'createdAt', sortDir: 'desc' }
    if (typeof filterValues.strategyId === 'string' && filterValues.strategyId) params.strategyId = filterValues.strategyId
    if (typeof filterValues.source === 'string' && filterValues.source) params.source = filterValues.source
    fetchProspectsList<ProfileItem>('/companies', params)
      .then((result) => {
        if (!cancelled) setData(result)
      })
      .catch(() => {
        if (!cancelled) setError(t('prospects.companies.loadError', 'Failed to load companies'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [filterValues, page, reloadKey, scopeVersion, t])

  const strategyNames = React.useMemo(() => new Map(strategies.map((strategy) => [strategy.id, strategy.name])), [strategies])
  const columns = React.useMemo<ColumnDef<ProfileItem>[]>(
    () => [
      {
        accessorKey: 'companyName',
        header: t('prospects.companies.columns.company', 'Company'),
        enableSorting: false,
        meta: { priority: 1, truncate: true, maxWidth: '18rem' },
        cell: ({ row }) => (
          <div className="min-w-0">
            <Link
              className="font-medium hover:underline"
              href={`/backend/prospects/companies/${row.original.customerCompanyId}?strategyId=${row.original.strategyId}`}
            >
              {row.original.companyName ?? '—'}
            </Link>
            <div className="truncate text-xs text-muted-foreground">{row.original.domain ?? ''}</div>
          </div>
        ),
      },
      {
        accessorKey: 'strategyId',
        header: t('prospects.workList.columns.strategy', 'Strategy'),
        enableSorting: false,
        meta: { priority: 2, truncate: true, maxWidth: '14rem' },
        cell: ({ row }) => strategyNames.get(row.original.strategyId) ?? '—',
      },
      {
        accessorKey: 'source',
        header: t('prospects.companies.columns.source', 'Source'),
        enableSorting: false,
        meta: { priority: 2 },
        cell: ({ row }) => <StatusBadge variant="neutral">{t(`prospects.companies.source.${row.original.source}`, row.original.source)}</StatusBadge>,
      },
      {
        accessorKey: 'discoveryReason',
        header: t('prospects.companies.columns.reason', 'Why it fits'),
        enableSorting: false,
        meta: { priority: 4, truncate: true, maxWidth: '20rem' },
        cell: ({ row }) => row.original.discoveryReason ?? '—',
      },
      {
        accessorKey: 'researchStatus',
        header: t('prospects.companies.columns.research', 'Research'),
        enableSorting: false,
        meta: { priority: 3 },
        cell: ({ row }) => t(`prospects.companies.research.${row.original.researchStatus}`, row.original.researchStatus),
      },
    ],
    [strategyNames, t],
  )

  return (
    <>
      {error ? <ErrorMessage label={error} /> : null}
      <DataTable<ProfileItem>
        title={t('prospects.companies.title', 'Target companies')}
        titleHeadingLevel={1}
        actions={(
          <div className="flex flex-wrap gap-2">
            {access.can(PROSPECTS_FEATURES.import) ? (
              <Button type="button" variant="outline" onClick={() => setDialog('import')}>
                {t('prospects.import.title', 'Import companies')}
              </Button>
            ) : null}
            {access.can(PROSPECTS_FEATURES.companiesManage) ? (
              <Button type="button" onClick={() => setDialog('add')}>
                {t('prospects.companies.add', 'Add company')}
              </Button>
            ) : null}
          </div>
        )}
        columns={columns}
        data={data?.items ?? []}
        extensionTableId="prospects.companies"
        filters={[
          {
            id: 'strategyId',
            label: t('prospects.workList.filters.strategy', 'Strategy'),
            type: 'select',
            options: strategies.map((strategy) => ({ value: strategy.id, label: strategy.name })),
          },
          {
            id: 'source',
            label: t('prospects.companies.columns.source', 'Source'),
            type: 'select',
            options: COMPANY_SOURCES.map((source) => ({ value: source, label: t(`prospects.companies.source.${source}`, source) })),
          },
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
        rowActions={(row) => (
          <RowActions
            items={[
              {
                id: 'open',
                label: t('prospects.workList.actions.openCompany', 'Open company'),
                href: `/backend/prospects/companies/${row.customerCompanyId}?strategyId=${row.strategyId}`,
              },
              { id: 'crm', label: t('prospects.companies.actions.openCrm', 'Open in CRM'), href: `/backend/customers/companies-v2/${row.customerCompanyId}` },
            ]}
          />
        )}
        onRowClick={(row) => router.push(`/backend/prospects/companies/${row.customerCompanyId}?strategyId=${row.strategyId}`)}
        pagination={{
          page,
          pageSize: PAGE_SIZE,
          total: data?.total ?? 0,
          totalPages: data?.totalPages ?? Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE)),
          onPageChange: setPage,
        }}
        isLoading={loading}
      />
      <AddCompanyDialog
        open={dialog === 'add'}
        strategies={strategies}
        defaultStrategyId={typeof filterValues.strategyId === 'string' ? filterValues.strategyId : null}
        onClose={() => setDialog(null)}
        onDone={() => setReloadKey((current) => current + 1)}
      />
      <ImportCompaniesDialog
        open={dialog === 'import'}
        strategies={strategies}
        defaultStrategyId={typeof filterValues.strategyId === 'string' ? filterValues.strategyId : null}
        onClose={() => setDialog(null)}
        onDone={() => setReloadKey((current) => current + 1)}
      />
    </>
  )
}

export default CompaniesTable
