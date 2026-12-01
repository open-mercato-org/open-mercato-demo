"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { DataTable } from '@open-mercato/ui/backend/DataTable'
import { RowActions } from '@open-mercato/ui/backend/RowActions'
import type { FilterValues } from '@open-mercato/ui/backend/FilterBar'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { Button } from '@open-mercato/ui/primitives/button'
import { Tabs, TabsList, TabsTrigger } from '@open-mercato/ui/primitives/tabs'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { BANDS, OUTREACH_STATES, PROSPECTS_FEATURES, type WorkListTab } from '../data/constants'
import { apiCallOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { loadStrategyOptions, loadTeam, postProspectsAction, PROSPECTS_API } from './api'
import { BandChip, FactStatusChip, NextActionLabel, OutreachStateChip } from './badges'
import { DelegateDialog, TakeOverDialog, WarmthDialog } from './ProspectDialogs'
import { AddCompanyDialog, ImportCompaniesDialog, ImportConnectionsDialog } from './EntryDialogs'
import { useProspectsAccess } from './useProspectsAccess'
import { useProspectsMutation } from './useProspectsMutation'
import type { StrategyOption, TeamMember, WorkListFactRow, WorkListProspectRow } from './types'

const PAGE_SIZE = 25

type WorkListResponse = {
  items: Array<WorkListProspectRow | WorkListFactRow>
  total: number
  totalPages: number
}

type DialogState =
  | { kind: 'warmth'; row: WorkListProspectRow }
  | { kind: 'take_over'; row: WorkListProspectRow }
  | { kind: 'delegate'; row: WorkListProspectRow }
  | { kind: 'add_company' }
  | { kind: 'import_companies' }
  | { kind: 'import_connections' }
  | null

type Translate = ReturnType<typeof useT>

function buildProspectColumns(
  t: Translate,
  strategies: Map<string, string>,
  team: Map<string, string>,
): ColumnDef<WorkListProspectRow>[] {
  return [
    {
      accessorKey: 'personName',
      header: t('prospects.workList.columns.person', 'Person · seat'),
      enableSorting: false,
      meta: { priority: 1, truncate: true, maxWidth: '16rem' },
      cell: ({ row }) => (
        <div className="min-w-0">
          <Link className="font-medium hover:underline" href={`/backend/customers/people-v2/${row.original.customerPersonId}`}>
            {row.original.personName ?? '—'}
          </Link>
          <div className="truncate text-xs text-muted-foreground">
            {row.original.seatRank ? `#${row.original.seatRank} · ` : ''}
            {row.original.seatTitle ?? ''}
          </div>
        </div>
      ),
    },
    {
      accessorKey: 'companyName',
      header: t('prospects.workList.columns.company', 'Company'),
      enableSorting: false,
      meta: { priority: 2, truncate: true, maxWidth: '14rem' },
      cell: ({ row }) => (
        <Link className="hover:underline" href={`/backend/prospects/companies/${row.original.customerCompanyId}?strategyId=${row.original.strategyId}`}>
          {row.original.companyName ?? '—'}
        </Link>
      ),
    },
    {
      accessorKey: 'strategyId',
      header: t('prospects.workList.columns.strategy', 'Strategy'),
      enableSorting: false,
      meta: { priority: 4, truncate: true, maxWidth: '12rem' },
      cell: ({ row }) => strategies.get(row.original.strategyId) ?? '—',
    },
    {
      accessorKey: 'band',
      header: t('prospects.workList.columns.band', 'Band'),
      enableSorting: false,
      meta: { priority: 2 },
      cell: ({ row }) => <BandChip band={row.original.band} />,
    },
    {
      accessorKey: 'score',
      header: t('prospects.workList.columns.score', 'Score'),
      enableSorting: false,
      meta: { priority: 1 },
      cell: ({ row }) => <span className="tabular-nums" data-testid="work-list-score">{row.original.score ?? '—'}</span>,
    },
    {
      accessorKey: 'nextAction',
      header: t('prospects.workList.columns.nextAction', 'Next action'),
      enableSorting: false,
      meta: { priority: 2 },
      cell: ({ row }) => (
        <NextActionLabel
          action={row.original.nextAction}
          introName={row.original.introUserId ? team.get(row.original.introUserId) ?? null : null}
        />
      ),
    },
    {
      accessorKey: 'outreachState',
      header: t('prospects.workList.columns.state', 'Outreach state'),
      enableSorting: false,
      meta: { priority: 3 },
      cell: ({ row }) => <OutreachStateChip state={row.original.outreachState} />,
    },
  ]
}

function buildFactColumns(t: Translate): ColumnDef<WorkListFactRow>[] {
  return [
    {
      accessorKey: 'companyName',
      header: t('prospects.workList.columns.company', 'Company'),
      enableSorting: false,
      meta: { priority: 1, truncate: true, maxWidth: '14rem' },
      cell: ({ row }) => (
        <Link className="hover:underline" href={`/backend/prospects/companies/${row.original.customerCompanyId}`}>
          {row.original.companyName ?? '—'}
        </Link>
      ),
    },
    {
      accessorKey: 'key',
      header: t('prospects.facts.fields.key', 'Key'),
      enableSorting: false,
      meta: { priority: 1 },
    },
    {
      accessorKey: 'value',
      header: t('prospects.facts.fields.value', 'Value'),
      enableSorting: false,
      meta: { priority: 1, truncate: true, maxWidth: '20rem' },
    },
    {
      accessorKey: 'confidence',
      header: t('prospects.facts.fields.confidence', 'Confidence'),
      enableSorting: false,
      meta: { priority: 3 },
      cell: ({ row }) => (row.original.confidence === null ? '—' : row.original.confidence.toFixed(2)),
    },
    {
      accessorKey: 'observedAt',
      header: t('prospects.facts.fields.observedAt', 'Observed on'),
      enableSorting: false,
      meta: { priority: 3 },
      cell: ({ row }) => (
        <span>
          {row.original.observedAt ?? '—'} ·{' '}
          <a className="underline" href={row.original.sourceUrl} target="_blank" rel="noopener noreferrer">
            {t('prospects.facts.source', 'Source')}
          </a>
        </span>
      ),
    },
    {
      accessorKey: 'status',
      header: t('prospects.facts.fields.status', 'Status'),
      enableSorting: false,
      meta: { priority: 2 },
      cell: ({ row }) => <FactStatusChip status={row.original.status} />,
    },
  ]
}

export function WorkList() {
  const t = useT()
  const router = useRouter()
  const access = useProspectsAccess()
  const scopeVersion = useOrganizationScopeVersion()
  const mutate = useProspectsMutation('prospects:work-list')
  const [tab, setTab] = React.useState<WorkListTab>('next')
  const [page, setPage] = React.useState(1)
  const [filterValues, setFilterValues] = React.useState<FilterValues>({})
  const [data, setData] = React.useState<WorkListResponse | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [reloadKey, setReloadKey] = React.useState(0)
  const [strategies, setStrategies] = React.useState<StrategyOption[]>([])
  const [team, setTeam] = React.useState<TeamMember[]>([])
  const [dialog, setDialog] = React.useState<DialogState>(null)

  React.useEffect(() => {
    let cancelled = false
    Promise.all([loadStrategyOptions(), loadTeam()]).then(([strategyOptions, members]) => {
      if (cancelled) return
      setStrategies(strategyOptions)
      setTeam(members)
    })
    return () => {
      cancelled = true
    }
  }, [scopeVersion])

  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    const params = new URLSearchParams({ tab, page: String(page), pageSize: String(PAGE_SIZE) })
    if (typeof filterValues.band === 'string' && filterValues.band) params.set('band', filterValues.band)
    if (typeof filterValues.strategyId === 'string' && filterValues.strategyId) params.set('strategyId', filterValues.strategyId)
    if (tab === 'next' && typeof filterValues.state === 'string' && filterValues.state) params.set('state', filterValues.state)
    apiCallOrThrow<WorkListResponse>(`${PROSPECTS_API}/work-list?${params.toString()}`)
      .then((call) => {
        if (!cancelled) setData(call.result ?? { items: [], total: 0, totalPages: 1 })
      })
      .catch(() => {
        if (!cancelled) setError(t('prospects.workList.error', 'Failed to load the work list'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [filterValues, page, reloadKey, scopeVersion, t, tab])

  const reload = React.useCallback(() => setReloadKey((current) => current + 1), [])
  const strategyNames = React.useMemo(() => new Map(strategies.map((strategy) => [strategy.id, strategy.name])), [strategies])
  const teamNames = React.useMemo(
    () => new Map(team.map((member) => [member.id, member.name || member.email || member.id])),
    [team],
  )
  const prospectColumns = React.useMemo(() => buildProspectColumns(t, strategyNames, teamNames), [strategyNames, t, teamNames])
  const factColumns = React.useMemo(() => buildFactColumns(t), [t])

  const filters = React.useMemo(() => {
    const list = [
      {
        id: 'band',
        label: t('prospects.workList.filters.band', 'Band'),
        type: 'select' as const,
        options: BANDS.map((band) => ({ value: band, label: t(`prospects.band.${band}`, band) })),
      },
      {
        id: 'strategyId',
        label: t('prospects.workList.filters.strategy', 'Strategy'),
        type: 'select' as const,
        options: strategies.map((strategy) => ({ value: strategy.id, label: strategy.name })),
      },
    ]
    if (tab === 'next') {
      list.push({
        id: 'state',
        label: t('prospects.workList.filters.state', 'Outreach state'),
        type: 'select' as const,
        options: OUTREACH_STATES.filter((state) => state !== 'on_hold').map((state) => ({
          value: state,
          label: t(`prospects.outreachState.${state}`, state),
        })),
      })
    }
    return list
  }, [strategies, t, tab])

  const confirmFact = React.useCallback(
    async (row: WorkListFactRow, action: 'confirm' | 'reject') => {
      try {
        await mutate({
          resourceKind: 'prospects.fact',
          resourceId: row.id,
          payload: {},
          operation: () => postProspectsAction(`/facts/${row.id}/${action}`, {}, row.updatedAt),
        })
        flash(
          action === 'confirm'
            ? t('prospects.facts.flash.confirmed', 'Fact confirmed')
            : t('prospects.facts.flash.rejected', 'Fact rejected'),
          'success',
        )
        reload()
      } catch (err) {
        flash(err instanceof Error && err.message ? err.message : t('prospects.facts.flash.failed', 'Action failed'), 'error')
      }
    },
    [mutate, reload, t],
  )

  const headerActions = (
    <div className="flex flex-wrap gap-2">
      {access.can(PROSPECTS_FEATURES.connectionsImport) ? (
        <Button type="button" variant="outline" onClick={() => setDialog({ kind: 'import_connections' })}>
          {t('prospects.connections.import', 'Import connections')}
        </Button>
      ) : null}
      {access.can(PROSPECTS_FEATURES.import) ? (
        <Button type="button" variant="outline" onClick={() => setDialog({ kind: 'import_companies' })}>
          {t('prospects.import.title', 'Import companies')}
        </Button>
      ) : null}
      {access.can(PROSPECTS_FEATURES.companiesManage) ? (
        <Button type="button" onClick={() => setDialog({ kind: 'add_company' })}>
          {t('prospects.companies.add', 'Add company')}
        </Button>
      ) : null}
    </div>
  )

  const pagination = {
    page,
    pageSize: PAGE_SIZE,
    total: data?.total ?? 0,
    totalPages: data?.totalPages ?? 1,
    onPageChange: setPage,
  }

  const filterHandlers = {
    filters,
    filterValues,
    onFiltersApply: (values: FilterValues) => {
      setFilterValues(values)
      setPage(1)
    },
    onFiltersClear: () => {
      setFilterValues({})
      setPage(1)
    },
  }

  const prospectRows = (data?.items ?? []).filter((item): item is WorkListProspectRow => item.kind === 'prospect')
  const factRows = (data?.items ?? []).filter((item): item is WorkListFactRow => item.kind === 'fact')

  return (
    <div className="space-y-4" data-testid="prospects-work-list">
      <Tabs
        value={tab}
        onValueChange={(value) => {
          setTab(value as WorkListTab)
          setPage(1)
        }}
        variant="underline"
      >
        <TabsList aria-label={t('prospects.workList.tabs.label', 'Work list views')}>
          <TabsTrigger value="next">{t('prospects.workList.tabs.next', 'Next actions')}</TabsTrigger>
          <TabsTrigger value="confirm">{t('prospects.workList.tabs.confirm', 'To confirm')}</TabsTrigger>
          <TabsTrigger value="on_hold">{t('prospects.workList.tabs.onHold', 'On hold')}</TabsTrigger>
        </TabsList>
      </Tabs>
      {error ? <ErrorMessage label={error} /> : null}
      {tab === 'confirm' ? (
        <DataTable<WorkListFactRow>
          title={t('prospects.workList.title', 'Work list')}
          titleHeadingLevel={1}
          actions={headerActions}
          columns={factColumns}
          data={factRows}
          extensionTableId="prospects.work-list.confirm"
          {...filterHandlers}
          rowActions={(row) =>
            access.can(PROSPECTS_FEATURES.factsConfirm) ? (
              <RowActions
                items={[
                  { id: 'confirm', label: t('prospects.facts.confirm', 'Confirm'), onSelect: () => void confirmFact(row, 'confirm') },
                  { id: 'reject', label: t('prospects.facts.reject', 'Reject'), destructive: true, onSelect: () => void confirmFact(row, 'reject') },
                  { id: 'open', label: t('prospects.workList.actions.openCompany', 'Open company'), href: `/backend/prospects/companies/${row.customerCompanyId}` },
                ]}
              />
            ) : null
          }
          pagination={pagination}
          isLoading={loading}
        />
      ) : (
        <DataTable<WorkListProspectRow>
          title={t('prospects.workList.title', 'Work list')}
          titleHeadingLevel={1}
          actions={headerActions}
          columns={prospectColumns}
          data={prospectRows}
          extensionTableId="prospects.work-list"
          entityId="prospects:prospect"
          {...filterHandlers}
          rowActions={(row) => {
            const isOwner = access.userId !== null && row.ownerUserId === access.userId
            const canReassign = access.can(PROSPECTS_FEATURES.reassign)
            const items = [
              { id: 'open', label: t('prospects.workList.actions.openPerson', 'Open person'), href: `/backend/customers/people-v2/${row.customerPersonId}` },
            ] as Array<{ id: string; label: string; href?: string; onSelect?: () => void }>
            if (access.can(PROSPECTS_FEATURES.warmthSet) && (isOwner || canReassign)) {
              items.push({ id: 'warmth', label: t('prospects.workList.actions.warmth', 'Set warmth'), onSelect: () => setDialog({ kind: 'warmth', row }) })
            }
            if (!isOwner && (access.can(PROSPECTS_FEATURES.takeOver) || canReassign)) {
              items.push({ id: 'take-over', label: t('prospects.workList.actions.takeOver', 'Take over'), onSelect: () => setDialog({ kind: 'take_over', row }) })
            }
            if (access.can(PROSPECTS_FEATURES.delegate) && (isOwner || canReassign)) {
              items.push({ id: 'delegate', label: t('prospects.workList.actions.delegate', 'Delegate'), onSelect: () => setDialog({ kind: 'delegate', row }) })
            }
            return <RowActions items={items} />
          }}
          onRowClick={(row) => router.push(`/backend/customers/people-v2/${row.customerPersonId}`)}
          pagination={pagination}
          isLoading={loading}
        />
      )}
      {dialog?.kind === 'warmth' ? (
        <WarmthDialog
          open
          prospect={{ id: dialog.row.id, updatedAt: dialog.row.updatedAt }}
          currentLevel={dialog.row.warmthLevel}
          onClose={() => setDialog(null)}
          onDone={reload}
        />
      ) : null}
      {dialog?.kind === 'take_over' ? (
        <TakeOverDialog
          open
          prospect={{ id: dialog.row.id, updatedAt: dialog.row.updatedAt }}
          canReassign={access.can(PROSPECTS_FEATURES.reassign)}
          onClose={() => setDialog(null)}
          onDone={reload}
        />
      ) : null}
      {dialog?.kind === 'delegate' ? (
        <DelegateDialog
          open
          prospect={{ id: dialog.row.id, updatedAt: dialog.row.updatedAt }}
          currentOperator={dialog.row.operatorUserId}
          onClose={() => setDialog(null)}
          onDone={reload}
        />
      ) : null}
      <AddCompanyDialog
        open={dialog?.kind === 'add_company'}
        strategies={strategies}
        defaultStrategyId={typeof filterValues.strategyId === 'string' ? filterValues.strategyId : null}
        onClose={() => setDialog(null)}
        onDone={reload}
      />
      <ImportCompaniesDialog
        open={dialog?.kind === 'import_companies'}
        strategies={strategies}
        defaultStrategyId={typeof filterValues.strategyId === 'string' ? filterValues.strategyId : null}
        onClose={() => setDialog(null)}
        onDone={reload}
      />
      <ImportConnectionsDialog open={dialog?.kind === 'import_connections'} onClose={() => setDialog(null)} onDone={reload} />
    </div>
  )
}

export default WorkList
