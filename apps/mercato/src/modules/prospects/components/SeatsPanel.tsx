"use client"

import * as React from 'react'
import Link from 'next/link'
import { z } from 'zod'
import { Plus } from 'lucide-react'
import type { CrudField } from '@open-mercato/ui/backend/CrudForm'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { createCrud } from '@open-mercato/ui/backend/utils/crud'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { MAX_SEAT_RANK, TEXT_LIMITS } from '../data/constants'
import { fetchProspectsList, postProspectsAction } from './api'
import { FormDialog } from './FormDialog'
import { useProspectsMutation } from './useProspectsMutation'
import type { SeatItem } from './types'

type SeatsPanelProps = {
  customerCompanyId: string
  strategyId: string
  canManage: boolean
  onChanged?: () => void
}

type SeatValues = {
  rank: string
  seatTitle: string
  firstName: string
  lastName: string
  profileUrl: string
  rationale: string
}

const optionalUrl = z
  .string()
  .trim()
  .max(TEXT_LIMITS.profileUrl, 'prospects.errors.tooLong')
  .refine((value) => value === '' || /^https?:\/\/\S+$/i.test(value), 'prospects.errors.invalidUrl')

export function SeatsPanel({ customerCompanyId, strategyId, canManage, onChanged }: SeatsPanelProps) {
  const t = useT()
  const mutate = useProspectsMutation('prospects:seats')
  const [items, setItems] = React.useState<SeatItem[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [reloadKey, setReloadKey] = React.useState(0)
  const [addOpen, setAddOpen] = React.useState(false)
  const [busyId, setBusyId] = React.useState<string | null>(null)

  React.useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    fetchProspectsList<SeatItem>('/seats', { customerCompanyId, strategyId, pageSize: '10', sortField: 'rank', sortDir: 'asc' })
      .then((result) => {
        if (!cancelled) setItems(result.items)
      })
      .catch(() => {
        if (!cancelled) setError(t('prospects.seats.loadError', 'Failed to load seats.'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [customerCompanyId, reloadKey, strategyId, t])

  const refresh = React.useCallback(() => {
    setReloadKey((current) => current + 1)
    onChanged?.()
  }, [onChanged])

  const promote = React.useCallback(
    async (seat: SeatItem) => {
      setBusyId(seat.id)
      try {
        await mutate({
          resourceKind: 'prospects.seat',
          resourceId: seat.id,
          payload: {},
          operation: () => postProspectsAction(`/seats/${seat.id}/promote`, {}, seat.updatedAt),
        })
        flash(t('prospects.seats.flash.promoted', 'Backup promoted to champion'), 'success')
        refresh()
      } catch (err) {
        flash(err instanceof Error && err.message ? err.message : t('prospects.seats.flash.failed', 'Action failed'), 'error')
      } finally {
        setBusyId(null)
      }
    },
    [mutate, refresh, t],
  )

  const freeRanks = React.useMemo(() => {
    const taken = new Set(items.map((seat) => seat.rank))
    return Array.from({ length: MAX_SEAT_RANK }, (_, index) => index + 1).filter((rank) => !taken.has(rank))
  }, [items])

  const fields = React.useMemo<CrudField[]>(
    () => [
      {
        id: 'rank',
        label: t('prospects.seats.fields.rank', 'Rank'),
        type: 'select',
        required: true,
        options: freeRanks.map((rank) => ({
          value: String(rank),
          label: rank === 1 ? t('prospects.seats.champion', 'Champion (#1)') : t('prospects.seats.backupRank', 'Backup (#{rank})', { rank }),
        })),
      },
      { id: 'seatTitle', label: t('prospects.seats.fields.seatTitle', 'Seat title'), type: 'text', required: true, layout: 'full' },
      { id: 'firstName', label: t('prospects.seats.fields.firstName', 'First name'), type: 'text', required: true, layout: 'half' },
      { id: 'lastName', label: t('prospects.seats.fields.lastName', 'Last name'), type: 'text', required: true, layout: 'half' },
      { id: 'profileUrl', label: t('prospects.seats.fields.profileUrl', 'Public profile URL'), type: 'text' },
      { id: 'rationale', label: t('prospects.seats.fields.rationale', 'Why this person'), type: 'textarea' },
    ],
    [freeRanks, t],
  )
  const schema = React.useMemo(
    () =>
      z.object({
        rank: z.string().regex(/^[1-3]$/, 'prospects.errors.required'),
        seatTitle: z.string().trim().min(1, 'prospects.errors.required').max(TEXT_LIMITS.seatTitle, 'prospects.errors.tooLong'),
        firstName: z.string().trim().min(1, 'prospects.errors.required').max(TEXT_LIMITS.personName, 'prospects.errors.tooLong'),
        lastName: z.string().trim().min(1, 'prospects.errors.required').max(TEXT_LIMITS.personName, 'prospects.errors.tooLong'),
        profileUrl: optionalUrl.optional().default(''),
        rationale: z.string().trim().max(TEXT_LIMITS.rationale, 'prospects.errors.tooLong').optional().default(''),
      }) as unknown as z.ZodType<SeatValues>,
    [],
  )
  const handleSubmit = React.useCallback(
    async (values: SeatValues) => {
      const payload = {
        customerCompanyId,
        strategyId,
        rank: Number(values.rank),
        seatTitle: values.seatTitle.trim(),
        rationale: values.rationale?.trim() ? values.rationale.trim() : null,
        person: {
          firstName: values.firstName.trim(),
          lastName: values.lastName.trim(),
          jobTitle: values.seatTitle.trim(),
          profileUrl: values.profileUrl?.trim() ? values.profileUrl.trim() : null,
        },
      }
      await mutate({
        resourceKind: 'prospects.seat',
        resourceId: customerCompanyId,
        payload,
        operation: () => createCrud('prospects/seats', payload),
      })
      flash(t('prospects.seats.flash.saved', 'Seat saved'), 'success')
      setAddOpen(false)
      refresh()
    },
    [customerCompanyId, mutate, refresh, strategyId, t],
  )

  return (
    <div className="space-y-3" data-testid="prospects-seats-panel">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{t('prospects.seats.title', 'Seats')}</h3>
        {canManage && freeRanks.length > 0 ? (
          <Button type="button" variant="outline" size="sm" onClick={() => setAddOpen(true)}>
            <Plus className="size-4" aria-hidden />
            {t('prospects.seats.add', 'Add seat')}
          </Button>
        ) : null}
      </div>
      {loading ? <LoadingMessage label={t('prospects.seats.loading', 'Loading seats…')} /> : null}
      {!loading && error ? <ErrorMessage label={error} /> : null}
      {!loading && !error && items.length === 0 ? <EmptyState title={t('prospects.seats.empty', 'No seats yet')} /> : null}
      {!loading && !error && items.length > 0 ? (
        <ol className="divide-y divide-border rounded-md border border-border">
          {items.map((seat) => (
            <li key={seat.id} className="flex flex-wrap items-start justify-between gap-3 p-3" data-testid={`prospects-seat-rank-${seat.rank}`}>
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium tabular-nums">#{seat.rank}</span>
                  <StatusBadge variant={seat.role === 'champion' ? 'success' : 'neutral'}>
                    {t(`prospects.seats.role.${seat.role}`, seat.role)}
                  </StatusBadge>
                  <Link className="font-medium underline" href={`/backend/customers/people-v2/${seat.customerPersonId}`}>
                    {seat.personName ?? t('prospects.seats.unknownPerson', 'Unknown person')}
                  </Link>
                </div>
                <p className="text-sm">{seat.seatTitle}</p>
                {seat.rationale ? <p className="text-sm text-muted-foreground">{seat.rationale}</p> : null}
              </div>
              {canManage && seat.rank > 1 ? (
                <Button type="button" size="sm" variant="outline" disabled={busyId === seat.id} onClick={() => promote(seat)}>
                  {t('prospects.seats.promote', 'Promote to champion')}
                </Button>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      <FormDialog<SeatValues>
        open={addOpen}
        testId="prospects-seat-dialog"
        title={t('prospects.seats.addTitle', 'Add seat')}
        description={t('prospects.seats.addDescription', 'Up to three ranked seats: one champion and two backups.')}
        fields={fields}
        schema={schema}
        initialValues={{ rank: freeRanks[0] ? String(freeRanks[0]) : '', seatTitle: '', firstName: '', lastName: '', profileUrl: '', rationale: '' }}
        submitLabel={t('prospects.actions.save', 'Save')}
        onClose={() => setAddOpen(false)}
        onSubmit={handleSubmit}
      />
    </div>
  )
}

export default SeatsPanel
