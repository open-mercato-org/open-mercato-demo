"use client"

import * as React from 'react'
import type { DashboardWidgetComponentProps } from '@open-mercato/shared/modules/dashboard/widgets'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Spinner } from '@open-mercato/ui/primitives/spinner'
import { fetchRollup } from './api'

type RollupKind = 'owner' | 'strategy' | 'hook'

type Column = { key: string; labelKey: string; fallback: string; read: (row: Record<string, unknown>) => string | number }

function bands(row: Record<string, unknown>, band: string): number {
  const value = row.bands && typeof row.bands === 'object' ? (row.bands as Record<string, unknown>)[band] : 0
  return typeof value === 'number' ? value : 0
}

function num(row: Record<string, unknown>, key: string): number {
  const value = row[key]
  return typeof value === 'number' ? value : 0
}

function text(row: Record<string, unknown>, key: string, fallback: string): string {
  const value = row[key]
  return typeof value === 'string' && value.length > 0 ? value : fallback
}

const COLUMNS: Record<RollupKind, Column[]> = {
  owner: [
    { key: 'owner', labelKey: 'bizdev_agents.rollup.columns.owner', fallback: 'Owner', read: (row) => text(row, 'ownerName', '—') },
    { key: 'hot', labelKey: 'bizdev_agents.rollup.columns.hot', fallback: 'Hot', read: (row) => bands(row, 'hot') },
    { key: 'warm', labelKey: 'bizdev_agents.rollup.columns.warm', fallback: 'Warm', read: (row) => bands(row, 'warm') },
    { key: 'pending', labelKey: 'bizdev_agents.rollup.columns.pending', fallback: 'Drafts pending', read: (row) => num(row, 'draftsPending') },
    { key: 'approved', labelKey: 'bizdev_agents.rollup.columns.approved', fallback: 'Approved', read: (row) => num(row, 'draftsApproved') },
    { key: 'sent', labelKey: 'bizdev_agents.rollup.columns.sent', fallback: 'Sent', read: (row) => num(row, 'draftsSent') },
    { key: 'calls', labelKey: 'bizdev_agents.rollup.columns.calls', fallback: 'Calls booked', read: (row) => num(row, 'callsBooked') },
  ],
  strategy: [
    { key: 'strategy', labelKey: 'bizdev_agents.rollup.columns.strategy', fallback: 'Strategy', read: (row) => text(row, 'strategyName', '—') },
    { key: 'version', labelKey: 'bizdev_agents.rollup.columns.version', fallback: 'Version', read: (row) => (typeof row.versionNumber === 'number' ? `v${row.versionNumber}` : '—') },
    { key: 'hot', labelKey: 'bizdev_agents.rollup.columns.hot', fallback: 'Hot', read: (row) => bands(row, 'hot') },
    { key: 'warm', labelKey: 'bizdev_agents.rollup.columns.warm', fallback: 'Warm', read: (row) => bands(row, 'warm') },
    { key: 'nurture', labelKey: 'bizdev_agents.rollup.columns.nurture', fallback: 'Nurture', read: (row) => bands(row, 'nurture') },
    { key: 'projects', labelKey: 'bizdev_agents.rollup.columns.projects', fallback: 'Projects', read: (row) => num(row, 'projects') },
  ],
  hook: [
    { key: 'hook', labelKey: 'bizdev_agents.rollup.columns.hook', fallback: 'Hook', read: (row) => text(row, 'hookTitle', '—') },
    { key: 'drafts', labelKey: 'bizdev_agents.rollup.columns.drafts', fallback: 'Drafts', read: (row) => num(row, 'drafts') },
    { key: 'approved', labelKey: 'bizdev_agents.rollup.columns.approved', fallback: 'Approved', read: (row) => num(row, 'approved') },
    { key: 'replies', labelKey: 'bizdev_agents.rollup.columns.replies', fallback: 'Replies', read: (row) => num(row, 'replies') },
    { key: 'calls', labelKey: 'bizdev_agents.rollup.columns.calls', fallback: 'Calls booked', read: (row) => num(row, 'callsBooked') },
  ],
}

export function createRollupWidget(kind: RollupKind) {
  return function RollupWidget({ refreshToken }: DashboardWidgetComponentProps<Record<string, never>>) {
    const t = useT()
    const [rows, setRows] = React.useState<Array<Record<string, unknown>> | null>(null)
    const [error, setError] = React.useState<string | null>(null)
    React.useEffect(() => {
      let cancelled = false
      setError(null)
      fetchRollup<Record<string, unknown>>(kind)
        .then((items) => {
          if (!cancelled) setRows(items)
        })
        .catch(() => {
          if (!cancelled) setError(t('bizdev_agents.rollup.error', 'Failed to load the roll-up.'))
        })
      return () => {
        cancelled = true
      }
    }, [refreshToken, t])
    if (error) return <p className="text-sm text-status-error-text">{error}</p>
    if (!rows) return <Spinner className="h-4 w-4" />
    if (rows.length === 0) return <p className="text-sm text-muted-foreground">{t('bizdev_agents.rollup.empty', 'No BizDev activity yet.')}</p>
    const columns = COLUMNS[kind]
    return (
      <div className="overflow-x-auto" data-testid={`bizdev-rollup-${kind}`}>
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-muted-foreground">
              {columns.map((column) => (
                <th key={column.key} className="px-2 py-1 font-medium">
                  {t(column.labelKey, column.fallback)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={index} className="border-t">
                {columns.map((column) => (
                  <td key={column.key} className="px-2 py-1">
                    {column.read(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
}
