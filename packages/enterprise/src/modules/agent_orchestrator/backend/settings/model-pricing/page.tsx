"use client"

/**
 * Model price catalog for the tenant: the price version every model is costed
 * with right now (override > deployment env > LiteLLM > models.dev > built-in
 * snapshot), whether a connected provider serves the model, and how the
 * tenant's agents used it in the last 30 days. Overrides are append-only price
 * versions, so this screen never edits a row in place.
 */

import * as React from 'react'
import type { LegacyColumnDef as ColumnDef } from '@tanstack/react-table/legacy'
import { Plus, RotateCw, TriangleAlert, PlugZap } from 'lucide-react'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { Button } from '@open-mercato/ui/primitives/button'
import { Tag } from '@open-mercato/ui/primitives/tag'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { SearchInput } from '@open-mercato/ui/primitives/search-input'
import { SegmentedControl, SegmentedControlItem } from '@open-mercato/ui/primitives/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { DataTable } from '@open-mercato/ui/backend/DataTable'
import { LoadingMessage, ErrorMessage } from '@open-mercato/ui/backend/detail'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import { useBackendChrome } from '@open-mercato/ui/backend/BackendChromeProvider'
import { hasFeature } from '@open-mercato/shared/security/features'
import { useT, useLocale } from '@open-mercato/shared/lib/i18n/context'
import { formatCost } from '../../../components/types'
import { PriceDetailDrawer } from './PriceDetailDrawer'
import { PriceOverrideDrawer, type OverridePrefill } from './PriceOverrideDrawer'
import { SOURCE_TAG_VARIANT, formatRate, formatTokens, type CatalogItemView, type CatalogResponse } from './pricingView'

const CATALOG_URL = '/api/agent_orchestrator/pricing/models'
type Scope = 'used' | 'available' | 'all'

export default function ModelPricingPage() {
  const t = useT()
  const locale = useLocale()
  const chrome = useBackendChrome()
  const canManage = hasFeature(chrome.payload?.grantedFeatures ?? [], 'agent_orchestrator.pricing.manage')
  const [data, setData] = React.useState<CatalogResponse | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [query, setQuery] = React.useState('')
  const [scope, setScope] = React.useState<Scope>('all')
  const [provider, setProvider] = React.useState<string>('all')
  const [selected, setSelected] = React.useState<CatalogItemView | null>(null)
  const [overrideOpen, setOverrideOpen] = React.useState(false)
  const [prefill, setPrefill] = React.useState<OverridePrefill | null>(null)
  const [page, setPage] = React.useState(1)
  const [pageSize, setPageSize] = React.useState(20)

  const load = React.useCallback(async (refresh = false) => {
    setLoading(true)
    const call = await apiCall<CatalogResponse>(refresh ? `${CATALOG_URL}?refresh=true` : CATALOG_URL)
    if (call.ok && call.result) {
      setData(call.result)
      setError(null)
    } else {
      setError(t('agent_orchestrator.pricing.loadError'))
    }
    setLoading(false)
  }, [t])

  React.useEffect(() => { void load() }, [load])

  const items = data?.items ?? []
  const providerOptions = React.useMemo(() => Array.from(new Set(items.map((item) => item.provider))).sort(), [items])
  const usedCount = items.filter((item) => item.usage).length
  const availableCount = items.filter((item) => item.available).length

  const filtered = React.useMemo(() => {
    const needle = query.trim().toLowerCase()
    return items.filter((item) => {
      if (scope === 'used' && !item.usage) return false
      if (scope === 'available' && !item.available) return false
      if (provider !== 'all' && item.provider !== provider) return false
      return !needle || item.key.toLowerCase().includes(needle)
    })
  }, [items, query, scope, provider])

  React.useEffect(() => { setPage(1) }, [query, scope, provider])

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize))
  const pagedRows = filtered.slice((page - 1) * pageSize, page * pageSize)

  const openOverride = React.useCallback((value: OverridePrefill | null) => {
    setPrefill(value)
    setOverrideOpen(true)
  }, [])

  const columns = React.useMemo<ColumnDef<CatalogItemView>[]>(() => [
    {
      id: 'model',
      header: t('agent_orchestrator.pricing.columns.model'),
      cell: ({ row }) => (
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate font-mono text-sm text-foreground">{row.original.model}</span>
          <span className="text-xs text-muted-foreground">{row.original.provider}</span>
        </div>
      ),
    },
    {
      id: 'source',
      header: t('agent_orchestrator.pricing.columns.source'),
      cell: ({ row }) => (
        <Tag variant={SOURCE_TAG_VARIANT[row.original.source] ?? 'neutral'}>
          {t(`agent_orchestrator.pricing.source.${row.original.source}`)}
        </Tag>
      ),
    },
    {
      id: 'input',
      header: t('agent_orchestrator.pricing.columns.input'),
      cell: ({ row }) => <span className="tabular-nums">{formatRate(row.original.inputPer1M, locale)}</span>,
    },
    {
      id: 'cached',
      header: t('agent_orchestrator.pricing.columns.cachedInput'),
      cell: ({ row }) => <span className="tabular-nums text-muted-foreground">{formatRate(row.original.cachedInputPer1M, locale)}</span>,
    },
    {
      id: 'output',
      header: t('agent_orchestrator.pricing.columns.output'),
      cell: ({ row }) => <span className="tabular-nums">{formatRate(row.original.outputPer1M, locale)}</span>,
    },
    {
      id: 'context',
      header: t('agent_orchestrator.pricing.columns.context'),
      cell: ({ row }) => (
        <div className="flex items-center gap-1.5">
          <span className="tabular-nums text-muted-foreground">{formatTokens(row.original.contextWindow, locale)}</span>
          {row.original.hasContextTiers ? <Tag variant="warning">{t('agent_orchestrator.pricing.tiered')}</Tag> : null}
        </div>
      ),
    },
    {
      id: 'usage',
      header: t('agent_orchestrator.pricing.columns.usage30d'),
      cell: ({ row }) => {
        const usage = row.original.usage
        if (!usage) return <span className="text-muted-foreground">—</span>
        return (
          <div className="flex flex-col gap-0.5">
            <span className="tabular-nums text-foreground">{formatCost(usage.costMicros, null, row.original.currency, locale)}</span>
            <span className="text-xs text-muted-foreground">
              {t('agent_orchestrator.pricing.usageLine', '{runs} runs · {agents} agents', { runs: usage.runs, agents: usage.agents })}
            </span>
          </div>
        )
      },
    },
    {
      id: 'available',
      header: t('agent_orchestrator.pricing.columns.available'),
      cell: ({ row }) =>
        row.original.available ? (
          <StatusBadge variant="success" dot>{t('agent_orchestrator.pricing.availableYes')}</StatusBadge>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
  ], [t, locale])

  const providers = data?.providers ?? []
  const unpriced = data?.unpricedModels ?? []

  return (
    <Page>
      <PageHeader
        title={t('agent_orchestrator.nav.modelPricing')}
        description={t('agent_orchestrator.pricing.description')}
        actions={
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => void load(true)} disabled={loading}>
              <RotateCw className="size-4" />
              {t('agent_orchestrator.pricing.refresh')}
            </Button>
            {canManage ? (
              <Button onClick={() => openOverride(null)}>
                <Plus className="size-4" />
                {t('agent_orchestrator.pricing.addOverride')}
              </Button>
            ) : null}
          </div>
        }
      />
      <PageBody className="space-y-4">
        {error ? <ErrorMessage label={error} /> : null}
        {!data && loading ? <LoadingMessage label={t('agent_orchestrator.pricing.loading')} /> : null}
        {data ? (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <PlugZap className="size-4 text-muted-foreground" />
              {providers.length === 0 ? (
                <span className="text-muted-foreground">{t('agent_orchestrator.pricing.noProviders')}</span>
              ) : (
                providers.map((entry) =>
                  entry.error ? (
                    <StatusBadge key={entry.provider} variant="warning" dot>
                      {t('agent_orchestrator.pricing.providerError', '{provider}: unreachable ({code})', { provider: entry.provider, code: entry.error })}
                    </StatusBadge>
                  ) : (
                    <StatusBadge key={entry.provider} variant="success" dot>
                      {t('agent_orchestrator.pricing.providerModels', '{provider}: {count} models', { provider: entry.provider, count: entry.modelCount })}
                    </StatusBadge>
                  ),
                )
              )}
              <span className="ml-auto text-xs text-muted-foreground">
                {t('agent_orchestrator.pricing.snapshotDate', 'Built-in snapshot: {date}', { date: data.builtinSnapshotDate ?? '—' })}
              </span>
            </div>

            {unpriced.length > 0 ? (
              <div className="flex flex-wrap items-center gap-2 rounded-md border border-status-warning-border bg-status-warning-bg px-3 py-2 text-sm text-status-warning-text">
                <TriangleAlert className="size-4 shrink-0" />
                <span>{t('agent_orchestrator.pricing.unpriced', '{count} provider models have no price', { count: unpriced.length })}</span>
                {canManage
                  ? unpriced.slice(0, 6).map((entry) => (
                      <Button
                        key={`${entry.provider}/${entry.model}`}
                        variant="ghost"
                        size="sm"
                        onClick={() => openOverride({ provider: entry.provider, model: entry.model })}
                      >
                        <span className="font-mono text-xs">{entry.model}</span>
                      </Button>
                    ))
                  : null}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-3">
              <SearchInput
                value={query}
                onChange={setQuery}
                placeholder={t('agent_orchestrator.pricing.searchPlaceholder')}
                className="w-full max-w-xs"
              />
              <SegmentedControl value={scope} onValueChange={(value) => setScope(value as Scope)}>
                <SegmentedControlItem value="all">{t('agent_orchestrator.pricing.scope.all', 'All ({count})', { count: items.length })}</SegmentedControlItem>
                <SegmentedControlItem value="available">{t('agent_orchestrator.pricing.scope.available', 'Available ({count})', { count: availableCount })}</SegmentedControlItem>
                <SegmentedControlItem value="used">{t('agent_orchestrator.pricing.scope.used', 'Used ({count})', { count: usedCount })}</SegmentedControlItem>
              </SegmentedControl>
              <Select value={provider} onValueChange={setProvider}>
                <SelectTrigger className="w-44">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('agent_orchestrator.pricing.allProviders')}</SelectItem>
                  {providerOptions.map((option) => (
                    <SelectItem key={option} value={option}>{option}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <DataTable<CatalogItemView>
              columns={columns}
              data={pagedRows}
              onRowClick={(row) => setSelected(row)}
              pagination={{
                page,
                pageSize,
                total: filtered.length,
                totalPages,
                onPageChange: setPage,
                pageSizeOptions: [20, 50, 100],
                onPageSizeChange: (next) => { setPageSize(next); setPage(1) },
              }}
            />
          </>
        ) : null}
      </PageBody>

      <PriceDetailDrawer
        item={selected}
        canManage={canManage}
        onOpenChange={(open) => { if (!open) setSelected(null) }}
        onAddVersion={(value) => openOverride(value)}
        onChanged={() => void load()}
      />
      <PriceOverrideDrawer
        open={overrideOpen}
        prefill={prefill}
        onOpenChange={setOverrideOpen}
        onSaved={() => {
          setSelected(null)
          void load()
        }}
      />
    </Page>
  )
}
