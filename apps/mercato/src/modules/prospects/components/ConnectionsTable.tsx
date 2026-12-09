"use client"

import * as React from 'react'
import Link from 'next/link'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { Building2, Info, Link2, UserRound } from 'lucide-react'
import { z } from 'zod'
import type { CrudField } from '@open-mercato/ui/backend/CrudForm'
import { createCrud } from '@open-mercato/ui/backend/utils/crud'
import { DataTable } from '@open-mercato/ui/backend/DataTable'
import { RowActions } from '@open-mercato/ui/backend/RowActions'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { Button } from '@open-mercato/ui/primitives/button'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { SegmentedControl, SegmentedControlItem } from '@open-mercato/ui/primitives/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { CONNECTION_STRENGTHS, PROSPECTS_FEATURES } from '../data/constants'
import { fetchProspectsList, loadStrategyOptions, postProspectsAction } from './api'
import { FormDialog } from './FormDialog'
import { ImportConnectionsDialog } from './EntryDialogs'
import { useProspectsAccess } from './useProspectsAccess'
import { useProspectsMutation } from './useProspectsMutation'
import type { ListResponse, StrategyOption } from './types'

const PAGE_SIZE = 25

type MatchFilter = 'all' | 'matched' | 'unmatched'

export type ConnectionItem = {
  id: string
  userId: string
  customerPersonId: string | null
  fullName: string | null
  companyName: string | null
  position: string | null
  profileUrl: string | null
  strength: string
  source: string
  connectedOn: string | null
  updatedAt: string | null
}

type Counts = { total: number; matched: number }

type AddTargetsValues = { strategyId: string }

export function uniqueCompanyNames(rows: ConnectionItem[]): string[] {
  const seen = new Map<string, string>()
  for (const row of rows) {
    const name = row.companyName?.trim()
    if (!name || row.customerPersonId) continue
    const key = name.toLowerCase()
    if (!seen.has(key)) seen.set(key, name)
  }
  return Array.from(seen.values())
}

function AddTargetsDialog({
  companies,
  strategies,
  onClose,
  onDone,
}: {
  companies: string[] | null
  strategies: StrategyOption[]
  onClose: () => void
  onDone: () => void
}) {
  const t = useT()
  const mutate = useProspectsMutation('prospects:connections-add-targets')
  const fields = React.useMemo<CrudField[]>(
    () => [
      {
        id: 'strategyId',
        label: t('prospects.companies.fields.strategy', 'Strategy'),
        type: 'select',
        required: true,
        options: strategies.map((strategy) => ({ value: strategy.id, label: strategy.name })),
      },
    ],
    [strategies, t],
  )
  const schema = React.useMemo(
    () => z.object({ strategyId: z.string().uuid('prospects.errors.required') }) as unknown as z.ZodType<AddTargetsValues>,
    [],
  )
  const submit = React.useCallback(
    async (values: AddTargetsValues) => {
      let added = 0
      for (const name of companies ?? []) {
        const payload = { strategyId: values.strategyId, source: 'manual', company: { name } }
        const result = await mutate({
          resourceKind: 'prospects.company_profile',
          resourceId: values.strategyId,
          payload,
          operation: () => createCrud<{ created?: boolean }>('prospects/companies', payload),
        })
        if (result.result?.created !== false) added += 1
      }
      flash(
        t('prospects.connections.flash.targetsAdded', '{count} companies added — research will look for your contacts there', { count: String(added) }),
        'success',
      )
      onDone()
      onClose()
    },
    [companies, mutate, onClose, onDone, t],
  )
  return (
    <FormDialog<AddTargetsValues>
      open={companies !== null}
      testId="prospects-connections-add-targets"
      title={t('prospects.connections.addTargets.title', 'Add companies as targets')}
      description={t('prospects.connections.addTargets.description', 'Adds {names} to a strategy. Research then maps the right people; when it finds your contact, the connection matches automatically.', {
        names: (companies ?? []).join(', '),
      })}
      fields={fields}
      schema={schema}
      initialValues={{ strategyId: strategies[0]?.id ?? '' }}
      submitLabel={t('prospects.connections.addTargets.submit', 'Add companies')}
      onClose={onClose}
      onSubmit={submit}
    />
  )
}

async function loadCounts(): Promise<Counts> {
  const [all, matched] = await Promise.all([
    fetchProspectsList<ConnectionItem>('/connections', { page: '1', pageSize: '1' }),
    fetchProspectsList<ConnectionItem>('/connections', { page: '1', pageSize: '1', matched: 'true' }),
  ])
  return { total: all.total ?? 0, matched: matched.total ?? 0 }
}

export function ConnectionsTable() {
  const t = useT()
  const access = useProspectsAccess()
  const scopeVersion = useOrganizationScopeVersion()
  const mutate = useProspectsMutation('prospects:connections')
  const [page, setPage] = React.useState(1)
  const [filter, setFilter] = React.useState<MatchFilter>('all')
  const [data, setData] = React.useState<ListResponse<ConnectionItem> | null>(null)
  const [counts, setCounts] = React.useState<Counts | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [reloadKey, setReloadKey] = React.useState(0)
  const [importOpen, setImportOpen] = React.useState(false)
  const [targetCompanies, setTargetCompanies] = React.useState<string[] | null>(null)
  const [strategies, setStrategies] = React.useState<StrategyOption[]>([])
  const canAddCompanies = access.can(PROSPECTS_FEATURES.companiesManage)

  React.useEffect(() => {
    let cancelled = false
    loadStrategyOptions().then((options) => {
      if (!cancelled) setStrategies(options)
    })
    return () => {
      cancelled = true
    }
  }, [scopeVersion])
  const reload = React.useCallback(() => setReloadKey((value) => value + 1), [])
  const canEdit = access.can(PROSPECTS_FEATURES.connectionsImport)

  useAppEvent('prospects.*', reload)

  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    const params: Record<string, string> = { page: String(page), pageSize: String(PAGE_SIZE), sortField: 'updatedAt', sortDir: 'desc' }
    if (filter === 'matched') params.matched = 'true'
    if (filter === 'unmatched') params.matched = 'false'
    Promise.all([fetchProspectsList<ConnectionItem>('/connections', params), loadCounts()])
      .then(([list, nextCounts]) => {
        if (cancelled) return
        setData(list)
        setCounts(nextCounts)
      })
      .catch(() => {
        if (!cancelled) setError(t('prospects.connections.errors.loadFailed', 'Failed to load connections'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [filter, page, reloadKey, scopeVersion, t])

  const changeStrength = React.useCallback(
    async (row: ConnectionItem, strength: string) => {
      if (strength === row.strength) return
      try {
        await mutate({
          resourceKind: 'prospects.connection',
          resourceId: row.id,
          payload: { strength },
          operation: () => postProspectsAction(`/connections/${encodeURIComponent(row.id)}/strength`, { strength }, row.updatedAt),
        })
        flash(t('prospects.connections.flash.strengthSaved', 'Strength updated — warmth is recalculated'), 'success')
        reload()
      } catch {
        flash(t('prospects.connections.errors.strengthFailed', 'Could not update the strength'), 'error')
      }
    },
    [mutate, reload, t],
  )

  const columns = React.useMemo<ColumnDef<ConnectionItem>[]>(
    () => [
      {
        accessorKey: 'fullName',
        header: t('prospects.connections.columns.person', 'Person'),
        enableSorting: false,
        meta: { priority: 1, truncate: true, maxWidth: '18rem' },
        cell: ({ row }) => (
          <div className="min-w-0">
            <div className="truncate font-medium">{row.original.fullName ?? '—'}</div>
            <div className="truncate text-xs text-muted-foreground">{row.original.position ?? ''}</div>
          </div>
        ),
      },
      {
        accessorKey: 'companyName',
        header: t('prospects.connections.columns.company', 'Company'),
        enableSorting: false,
        meta: { priority: 2, truncate: true, maxWidth: '16rem' },
        cell: ({ row }) => <span className="truncate">{row.original.companyName ?? '—'}</span>,
      },
      {
        accessorKey: 'customerPersonId',
        header: t('prospects.connections.columns.match', 'In CRM'),
        enableSorting: false,
        meta: { priority: 1 },
        cell: ({ row }) =>
          row.original.customerPersonId ? (
            <Link
              href={`/backend/customers/people-v2/${row.original.customerPersonId}`}
              className="inline-flex items-center gap-1.5"
              onClick={(event) => event.stopPropagation()}
            >
              <StatusBadge variant="success" dot>
                {t('prospects.connections.matched', 'Matched')}
              </StatusBadge>
              <span className="text-xs text-muted-foreground underline-offset-2 hover:underline">
                {t('prospects.connections.openPerson', 'Open person')}
              </span>
            </Link>
          ) : (
            <StatusBadge variant="neutral">{t('prospects.connections.notMatched', 'Not in CRM yet')}</StatusBadge>
          ),
      },
      {
        accessorKey: 'strength',
        header: t('prospects.connections.columns.strength', 'How well you know them'),
        enableSorting: false,
        meta: { priority: 1 },
        cell: ({ row }) => (
          <div onClick={(event) => event.stopPropagation()}>
            <Select value={row.original.strength} onValueChange={(value) => void changeStrength(row.original, value)} disabled={!canEdit}>
              <SelectTrigger size="sm" className="w-36" aria-label={t('prospects.connections.columns.strength', 'How well you know them')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CONNECTION_STRENGTHS.map((strength) => (
                  <SelectItem key={strength} value={strength}>
                    {t(`prospects.connections.strength.${strength}`, strength)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ),
      },
      {
        accessorKey: 'connectedOn',
        header: t('prospects.connections.columns.connectedOn', 'Connected on'),
        enableSorting: false,
        meta: { priority: 3 },
        cell: ({ row }) => <span className="text-sm text-muted-foreground">{row.original.connectedOn ?? '—'}</span>,
      },
    ],
    [canEdit, changeStrength, t],
  )

  const title = React.useMemo(
    () => (
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <h1 className="text-base font-semibold text-foreground">{t('prospects.connections.title', 'My connections')}</h1>
        <SegmentedControl
          value={filter}
          onValueChange={(value) => {
            setFilter(value as MatchFilter)
            setPage(1)
          }}
          size="sm"
          aria-label={t('prospects.connections.filterLabel', 'Filter connections')}
        >
          <SegmentedControlItem value="all">
            {t('prospects.connections.filter.all', 'All {count}', { count: String(counts?.total ?? 0) })}
          </SegmentedControlItem>
          <SegmentedControlItem value="matched">
            {t('prospects.connections.filter.matched', 'Matched {count}', { count: String(counts?.matched ?? 0) })}
          </SegmentedControlItem>
          <SegmentedControlItem value="unmatched">
            {t('prospects.connections.filter.unmatched', 'Not in CRM {count}', {
              count: String(Math.max(0, (counts?.total ?? 0) - (counts?.matched ?? 0))),
            })}
          </SegmentedControlItem>
        </SegmentedControl>
      </div>
    ),
    [counts, filter, t],
  )

  const showExplainer = counts !== null && counts.total > 0
  return (
    <div className="space-y-4" data-testid="prospects-connections">
      {showExplainer ? (
        <div className="flex items-start gap-3 rounded-lg border border-status-info-border bg-status-info-bg px-4 py-3 text-sm text-status-info-text">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-medium">
              {counts.matched > 0
                ? t('prospects.connections.explainer.matchedTitle', '{matched} of your {total} connections are people we are targeting', {
                    matched: String(counts.matched),
                    total: String(counts.total),
                  })
                : t('prospects.connections.explainer.noneTitle', 'None of your {total} connections is a targeted person yet', {
                    total: String(counts.total),
                  })}
            </p>
            <p>
              {t(
                'prospects.connections.explainer.body',
                'A connection is matched to a CRM person by LinkedIn profile URL, then by full name + company. Matching runs on import and every time research adds a champion. A match warms up that prospect: your strength sets its warmth (knows well → Ally, knows → Acquaintance, met → Connected) and the work list shows who knows them.',
              )}
            </p>
          </div>
        </div>
      ) : null}
      {error ? <ErrorMessage label={error} /> : null}
      <DataTable<ConnectionItem>
        title={title}
        actions={
          canEdit ? (
            <Button type="button" onClick={() => setImportOpen(true)}>
              <Link2 className="size-4" aria-hidden="true" />
              {t('prospects.connections.import', 'Import connections')}
            </Button>
          ) : null
        }
        columns={columns}
        data={data?.items ?? []}
        extensionTableId="prospects.connections"
        isLoading={loading}
        emptyState={
          <div className="flex flex-col items-center gap-2 py-10 text-center">
            <UserRound className="size-6 text-muted-foreground" aria-hidden="true" />
            <p className="font-medium">{t('prospects.connections.empty.title', 'No connections imported yet')}</p>
            <p className="max-w-md text-sm text-muted-foreground">
              {t(
                'prospects.connections.empty.description',
                'Export your connections from LinkedIn (Settings → Data privacy → Get a copy of your data → Connections) and import the Connections.csv file here.',
              )}
            </p>
          </div>
        }
        rowActions={(row) =>
          row.customerPersonId ? (
            <RowActions
              items={[
                { id: 'open', label: t('prospects.connections.openPerson', 'Open person'), href: `/backend/customers/people-v2/${row.customerPersonId}` },
              ]}
            />
          ) : canAddCompanies && row.companyName ? (
            <RowActions
              items={[
                {
                  id: 'add-target',
                  label: t('prospects.connections.addTarget', 'Add company as target'),
                  onSelect: () => setTargetCompanies(uniqueCompanyNames([row])),
                },
              ]}
            />
          ) : null
        }
        bulkActions={
          canAddCompanies
            ? [
                {
                  id: 'add-targets',
                  label: t('prospects.connections.addTargets.bulk', 'Add their companies as targets'),
                  icon: Building2,
                  onExecute: (rows: ConnectionItem[]) => {
                    const names = uniqueCompanyNames(rows)
                    if (names.length === 0) {
                      flash(t('prospects.connections.addTargets.none', 'All selected contacts are already matched in CRM'), 'success')
                      return false
                    }
                    setTargetCompanies(names)
                    return true
                  },
                },
              ]
            : undefined
        }
        pagination={{
          page,
          pageSize: PAGE_SIZE,
          total: data?.total ?? 0,
          totalPages: Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE)),
          onPageChange: setPage,
        }}
      />
      <ImportConnectionsDialog open={importOpen} onClose={() => setImportOpen(false)} onDone={reload} />
      <AddTargetsDialog companies={targetCompanies} strategies={strategies} onClose={() => setTargetCompanies(null)} onDone={reload} />
    </div>
  )
}

export default ConnectionsTable
