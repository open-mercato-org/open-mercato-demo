"use client"

import * as React from 'react'
import { z } from 'zod'
import { Plus } from 'lucide-react'
import type { CrudField } from '@open-mercato/ui/backend/CrudForm'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { createCrud } from '@open-mercato/ui/backend/utils/crud'
import { TEXT_LIMITS } from '../data/constants'
import { fetchProspectsList, postProspectsAction } from './api'
import { FactStatusChip } from './badges'
import { FormDialog } from './FormDialog'
import { useProspectsMutation } from './useProspectsMutation'
import type { FactItem } from './types'

type FactsPanelProps = {
  customerCompanyId: string
  strategyId?: string | null
  canManage: boolean
  canConfirm: boolean
  onChanged?: () => void
}

type AddFactValues = { key: string; value: string; sourceUrl: string; observedAt: string }
type RejectValues = { reason: string }

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

export function FactsPanel({ customerCompanyId, strategyId, canManage, canConfirm, onChanged }: FactsPanelProps) {
  const t = useT()
  const mutate = useProspectsMutation('prospects:facts')
  const [items, setItems] = React.useState<FactItem[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [reloadKey, setReloadKey] = React.useState(0)
  const [addOpen, setAddOpen] = React.useState(false)
  const [rejecting, setRejecting] = React.useState<FactItem | null>(null)
  const [busyId, setBusyId] = React.useState<string | null>(null)

  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchProspectsList<FactItem>('/facts', { customerCompanyId, pageSize: '100', sortField: 'observedAt', sortDir: 'desc' })
      .then((result) => {
        if (!cancelled) setItems(result.items)
      })
      .catch(() => {
        if (!cancelled) setError(t('prospects.facts.loadError', 'Failed to load facts.'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [customerCompanyId, reloadKey, t])

  const refresh = React.useCallback(() => {
    setReloadKey((current) => current + 1)
    onChanged?.()
  }, [onChanged])

  const confirmFact = React.useCallback(
    async (fact: FactItem) => {
      setBusyId(fact.id)
      try {
        await mutate({
          resourceKind: 'prospects.fact',
          resourceId: fact.id,
          payload: {},
          operation: () => postProspectsAction(`/facts/${fact.id}/confirm`, {}, fact.updatedAt),
        })
        flash(t('prospects.facts.flash.confirmed', 'Fact confirmed'), 'success')
        refresh()
      } catch (err) {
        flash(err instanceof Error && err.message ? err.message : t('prospects.facts.flash.failed', 'Action failed'), 'error')
      } finally {
        setBusyId(null)
      }
    },
    [mutate, refresh, t],
  )

  const addFields = React.useMemo<CrudField[]>(
    () => [
      {
        id: 'key',
        label: t('prospects.facts.fields.key', 'Key'),
        type: 'text',
        required: true,
        suggestions: ['industry', 'headcount', 'hq_country', 'tech.erp', 'trigger:new_coo', 'trigger:fleet_expansion', 'trigger:funding_round'],
        description: t('prospects.facts.fields.keyHelp', 'Dotted slug, e.g. headcount, hq_country or trigger:new_coo'),
      },
      { id: 'value', label: t('prospects.facts.fields.value', 'Value'), type: 'textarea', required: true },
      { id: 'sourceUrl', label: t('prospects.facts.fields.sourceUrl', 'Source URL'), type: 'text', required: true },
      { id: 'observedAt', label: t('prospects.facts.fields.observedAt', 'Observed on'), type: 'date', required: true },
    ],
    [t],
  )
  const addSchema = React.useMemo(
    () =>
      z.object({
        key: z
          .string()
          .trim()
          .min(1, 'prospects.errors.required')
          .max(TEXT_LIMITS.factKey, 'prospects.errors.tooLong')
          .regex(/^[a-z0-9_]+(?:[.:][a-z0-9_]+)*$/, 'prospects.errors.invalidFactKey'),
        value: z.string().trim().min(1, 'prospects.errors.required').max(TEXT_LIMITS.factValue, 'prospects.errors.tooLong'),
        sourceUrl: z.string().trim().url('prospects.errors.invalidUrl').max(TEXT_LIMITS.sourceUrl, 'prospects.errors.tooLong'),
        observedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'prospects.errors.invalidDate'),
      }) as z.ZodType<AddFactValues>,
    [],
  )
  const handleAdd = React.useCallback(
    async (values: AddFactValues) => {
      const payload = {
        customerCompanyId,
        strategyId: strategyId ?? null,
        key: values.key.trim(),
        value: values.value.trim(),
        sourceUrl: values.sourceUrl.trim(),
        observedAt: values.observedAt,
      }
      await mutate({
        resourceKind: 'prospects.fact',
        resourceId: customerCompanyId,
        payload,
        operation: () => createCrud('prospects/facts', payload),
      })
      flash(t('prospects.facts.flash.added', 'Fact recorded'), 'success')
      setAddOpen(false)
      refresh()
    },
    [customerCompanyId, mutate, refresh, strategyId, t],
  )

  const rejectFields = React.useMemo<CrudField[]>(
    () => [{ id: 'reason', label: t('prospects.facts.fields.rejectReason', 'Reason'), type: 'textarea' }],
    [t],
  )
  const rejectSchema = React.useMemo(
    () => z.object({ reason: z.string().trim().max(TEXT_LIMITS.rejectedReason, 'prospects.errors.tooLong').optional().default('') }) as unknown as z.ZodType<RejectValues>,
    [],
  )
  const handleReject = React.useCallback(
    async (values: RejectValues) => {
      if (!rejecting) return
      const payload = { reason: values.reason?.trim() ? values.reason.trim() : null }
      await mutate({
        resourceKind: 'prospects.fact',
        resourceId: rejecting.id,
        payload,
        operation: () => postProspectsAction(`/facts/${rejecting.id}/reject`, payload, rejecting.updatedAt),
      })
      flash(t('prospects.facts.flash.rejected', 'Fact rejected'), 'success')
      setRejecting(null)
      refresh()
    },
    [mutate, refresh, rejecting, t],
  )

  return (
    <div className="space-y-3" data-testid="prospects-facts-panel">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{t('prospects.facts.title', 'Facts')}</h3>
        {canManage ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="size-4" aria-hidden />
            {t('prospects.facts.add', 'Add fact')}
          </Button>
        ) : null}
      </div>
      {loading ? <LoadingMessage label={t('prospects.facts.loading', 'Loading facts…')} /> : null}
      {!loading && error ? <ErrorMessage label={error} /> : null}
      {!loading && !error && items.length === 0 ? (
        <EmptyState title={t('prospects.facts.empty', 'No facts recorded yet')} />
      ) : null}
      {!loading && !error && items.length > 0 ? (
        <ul className="divide-y divide-border rounded-md border border-border">
          {items.map((fact) => (
            <li key={fact.id} className="flex flex-wrap items-start justify-between gap-3 p-3" data-testid={`prospects-fact-${fact.key}`}>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{fact.key}</span>
                  <FactStatusChip status={fact.status} />
                  {fact.confidence !== null ? (
                    <span className="text-xs text-muted-foreground">
                      {t('prospects.facts.confidence', 'Confidence {value}', { value: fact.confidence.toFixed(2) })}
                    </span>
                  ) : null}
                </div>
                <p className="break-words text-sm">{fact.value}</p>
                <p className="text-xs text-muted-foreground">
                  {fact.observedAt ?? '—'} ·{' '}
                  <a className="underline" href={fact.sourceUrl} target="_blank" rel="noopener noreferrer">
                    {t('prospects.facts.source', 'Source')}
                  </a>
                </p>
              </div>
              {canConfirm && fact.status === 'likely' ? (
                <div className="flex shrink-0 gap-2">
                  <Button type="button" size="sm" disabled={busyId === fact.id} onClick={() => confirmFact(fact)}>
                    {t('prospects.facts.confirm', 'Confirm')}
                  </Button>
                  <Button type="button" size="sm" variant="outline" disabled={busyId === fact.id} onClick={() => setRejecting(fact)}>
                    {t('prospects.facts.reject', 'Reject')}
                  </Button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <FormDialog<AddFactValues>
        open={addOpen}
        testId="prospects-add-fact-dialog"
        title={t('prospects.facts.addTitle', 'Record a fact')}
        description={t('prospects.facts.addDescription', 'Every fact needs a source and the date it was true or published.')}
        fields={addFields}
        schema={addSchema}
        initialValues={{ key: '', value: '', sourceUrl: '', observedAt: todayIso() }}
        submitLabel={t('prospects.actions.save', 'Save')}
        onClose={() => setAddOpen(false)}
        onSubmit={handleAdd}
      />
      <FormDialog<RejectValues>
        open={rejecting !== null}
        testId="prospects-reject-fact-dialog"
        title={t('prospects.facts.rejectTitle', 'Reject fact')}
        fields={rejectFields}
        schema={rejectSchema}
        initialValues={{ reason: '' }}
        submitLabel={t('prospects.facts.reject', 'Reject')}
        onClose={() => setRejecting(null)}
        onSubmit={handleReject}
      />
    </div>
  )
}

export default FactsPanel
