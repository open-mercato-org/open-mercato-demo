"use client"

import * as React from 'react'
import { z } from 'zod'
import type { CrudField } from '@open-mercato/ui/backend/CrudForm'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { ErrorMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { FileUploadArea } from '@open-mercato/ui/primitives/file-upload'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { StatusBadge } from '@open-mercato/ui/primitives/status-badge'
import { createCrud } from '@open-mercato/ui/backend/utils/crud'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { COMPANY_IMPORT_MAX_BYTES, CONNECTIONS_IMPORT_MAX_BYTES, TEXT_LIMITS } from '../data/constants'
import { postProspectsAction, readFileAsText } from './api'
import { FormDialog } from './FormDialog'
import { useProspectsMutation } from './useProspectsMutation'
import type { StrategyOption } from './types'

type AddCompanyValues = {
  strategyId: string
  name: string
  domain: string
  websiteUrl: string
  industry: string
  country: string
  headcount: string
}

const optionalText = (max: number) => z.string().trim().max(max, 'prospects.errors.tooLong').optional().default('')

export function AddCompanyDialog({
  open,
  strategies,
  defaultStrategyId,
  onClose,
  onDone,
}: {
  open: boolean
  strategies: StrategyOption[]
  defaultStrategyId: string | null
  onClose: () => void
  onDone: () => void
}) {
  const t = useT()
  const mutate = useProspectsMutation('prospects:add-company')
  const fields = React.useMemo<CrudField[]>(
    () => [
      {
        id: 'strategyId',
        label: t('prospects.companies.fields.strategy', 'Strategy'),
        type: 'select',
        required: true,
        options: strategies.map((strategy) => ({ value: strategy.id, label: strategy.name })),
      },
      { id: 'name', label: t('prospects.companies.fields.name', 'Company name'), type: 'text', required: true },
      { id: 'domain', label: t('prospects.companies.fields.domain', 'Domain'), type: 'text', layout: 'half' },
      { id: 'websiteUrl', label: t('prospects.companies.fields.website', 'Website'), type: 'text', layout: 'half' },
      { id: 'industry', label: t('prospects.companies.fields.industry', 'Industry'), type: 'text', layout: 'half' },
      { id: 'country', label: t('prospects.companies.fields.country', 'HQ country (ISO code)'), type: 'text', layout: 'half' },
      { id: 'headcount', label: t('prospects.companies.fields.headcount', 'Headcount'), type: 'number', layout: 'half' },
    ],
    [strategies, t],
  )
  const schema = React.useMemo(
    () =>
      z.object({
        strategyId: z.string().uuid('prospects.errors.required'),
        name: z.string().trim().min(1, 'prospects.errors.required').max(TEXT_LIMITS.companyName, 'prospects.errors.tooLong'),
        domain: optionalText(TEXT_LIMITS.domain),
        websiteUrl: optionalText(TEXT_LIMITS.websiteUrl).refine(
          (value) => value === '' || /^https?:\/\/\S+$/i.test(value),
          'prospects.errors.invalidUrl',
        ),
        industry: optionalText(TEXT_LIMITS.industry),
        country: z
          .string()
          .trim()
          .refine((value) => value === '' || /^[A-Za-z]{2}$/.test(value), 'prospects.errors.invalidCountry')
          .optional()
          .default(''),
        headcount: z
          .union([z.string(), z.number()])
          .optional()
          .transform((value) => (value === undefined || value === null ? '' : String(value)))
          .refine((value) => value === '' || /^\d+$/.test(value), 'prospects.errors.invalidHeadcount'),
      }) as unknown as z.ZodType<AddCompanyValues>,
    [],
  )
  const handleSubmit = React.useCallback(
    async (values: AddCompanyValues) => {
      const payload = {
        strategyId: values.strategyId,
        source: 'manual',
        company: {
          name: values.name.trim(),
          domain: values.domain?.trim() || null,
          websiteUrl: values.websiteUrl?.trim() || null,
          industry: values.industry?.trim() || null,
          country: values.country?.trim() ? values.country.trim().toUpperCase() : null,
          headcount: values.headcount ? Number(values.headcount) : null,
        },
      }
      const result = await mutate({
        resourceKind: 'prospects.company_profile',
        resourceId: values.strategyId,
        payload,
        operation: () => createCrud<{ created?: boolean }>('prospects/companies', payload),
      })
      flash(
        result.result?.created === false
          ? t('prospects.companies.flash.alreadyInStrategy', 'The company is already in this strategy')
          : t('prospects.companies.flash.added', 'Company added'),
        'success',
      )
      onDone()
      onClose()
    },
    [mutate, onClose, onDone, t],
  )
  return (
    <FormDialog<AddCompanyValues>
      open={open}
      testId="prospects-add-company-dialog"
      title={t('prospects.companies.addTitle', 'Add company')}
      description={t('prospects.companies.addDescription', 'The CRM company is reused when the domain or name already exists.')}
      fields={fields}
      schema={schema}
      initialValues={{ strategyId: defaultStrategyId ?? strategies[0]?.id ?? '', name: '', domain: '', websiteUrl: '', industry: '', country: '', headcount: '' }}
      submitLabel={t('prospects.companies.add', 'Add company')}
      onClose={onClose}
      onSubmit={handleSubmit}
    />
  )
}

type PreviewRow = {
  line: number
  status: 'new' | 'existing' | 'invalid'
  errors?: Record<string, string>
  record: { name: string } | null
  match?: { displayName: string | null }
}

type PreviewResult = {
  previewId: string
  rows: PreviewRow[]
  counts: { new: number; existing: number; invalid: number }
}

const PREVIEW_STATUS_VARIANT = { new: 'success', existing: 'info', invalid: 'error' } as const

export function ImportCompaniesDialog({
  open,
  strategies,
  defaultStrategyId,
  onClose,
  onDone,
}: {
  open: boolean
  strategies: StrategyOption[]
  defaultStrategyId: string | null
  onClose: () => void
  onDone: () => void
}) {
  const t = useT()
  const mutate = useProspectsMutation('prospects:import-companies')
  const [strategyId, setStrategyId] = React.useState<string>(defaultStrategyId ?? '')
  const [preview, setPreview] = React.useState<PreviewResult | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)

  React.useEffect(() => {
    if (!open) {
      setPreview(null)
      setError(null)
      setBusy(false)
    } else {
      setStrategyId((current) => current || defaultStrategyId || strategies[0]?.id || '')
    }
  }, [defaultStrategyId, open, strategies])

  const handleFiles = React.useCallback(
    async (files: File[]) => {
      const file = files[0]
      if (!file || !strategyId) return
      setBusy(true)
      setError(null)
      try {
        const content = await readFileAsText(file)
        const result = await postProspectsAction<PreviewResult>('/import/preview', { strategyId, content })
        setPreview(result)
      } catch (err) {
        setError(err instanceof Error && err.message ? err.message : t('prospects.import.errors.previewFailed', 'Preview failed'))
      } finally {
        setBusy(false)
      }
    },
    [strategyId, t],
  )

  const commit = React.useCallback(async () => {
    if (!preview || busy) return
    setBusy(true)
    try {
      const payload = { previewId: preview.previewId }
      await mutate({
        resourceKind: 'prospects.company_profile',
        resourceId: strategyId,
        payload,
        operation: () => postProspectsAction('/import/commit', payload),
      })
      flash(t('prospects.import.flash.started', 'Import started — progress is shown in the top bar'), 'success')
      onDone()
      onClose()
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('prospects.import.errors.commitFailed', 'Import failed'))
    } finally {
      setBusy(false)
    }
  }, [busy, mutate, onClose, onDone, preview, strategyId, t])

  const handleKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
        event.preventDefault()
        void commit()
      }
    },
    [commit],
  )

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent className="sm:max-w-2xl" onKeyDown={handleKeyDown} data-testid="prospects-import-companies-dialog">
        <DialogHeader>
          <DialogTitle>{t('prospects.import.title', 'Import companies')}</DialogTitle>
          <DialogDescription>
            {t('prospects.import.description', 'CSV with columns name, domain, website, industry, country, headcount, notes (up to 500 rows).')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1 text-sm">
            <span className="font-medium">{t('prospects.companies.fields.strategy', 'Strategy')}</span>
            <Select
              value={strategyId || undefined}
              onValueChange={(value) => {
                setStrategyId(value)
                setPreview(null)
              }}
            >
              <SelectTrigger className="w-full" data-testid="prospects-import-strategy">
                <SelectValue placeholder={t('prospects.companies.selectStrategy', 'Select a strategy')} />
              </SelectTrigger>
              <SelectContent>
                {strategies.map((strategy) => (
                  <SelectItem key={strategy.id} value={strategy.id}>
                    {strategy.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <FileUploadArea
            accept=".csv,text/csv"
            multiple={false}
            maxSizeBytes={COMPANY_IMPORT_MAX_BYTES}
            disabled={busy || !strategyId}
            onFilesSelected={(files) => void handleFiles(files)}
            heading={t('prospects.import.drop', 'Drop a CSV file or browse')}
          />
          {error ? <ErrorMessage label={error} /> : null}
          {preview ? (
            <div className="space-y-2" data-testid="prospects-import-preview">
              <p className="text-sm">
                {t('prospects.import.counts', '{new} new · {existing} existing · {invalid} invalid', preview.counts)}
              </p>
              <ul className="max-h-64 divide-y divide-border overflow-y-auto rounded-md border border-border">
                {preview.rows.map((row) => (
                  <li key={row.line} className="flex flex-wrap items-center justify-between gap-2 p-2 text-sm" data-testid={`prospects-import-row-${row.line}`}>
                    <span className="min-w-0 truncate">
                      {t('prospects.import.line', 'Line {line}', { line: row.line })} · {row.record?.name ?? '—'}
                      {row.errors
                        ? ` — ${Object.entries(row.errors)
                            .map(([field, message]) => `${field}: ${t(message, message)}`)
                            .join(', ')}`
                        : ''}
                    </span>
                    <StatusBadge variant={PREVIEW_STATUS_VARIANT[row.status]}>{t(`prospects.import.status.${row.status}`, row.status)}</StatusBadge>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('prospects.actions.cancel', 'Cancel')}
          </Button>
          <Button type="button" disabled={!preview || busy || preview.counts.new + preview.counts.existing === 0} onClick={() => void commit()}>
            {t('prospects.import.commit', 'Import valid rows')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

type ConnectionsImportResult = { imported: number; updated: number; skipped: number; matched: number }

export function ImportConnectionsDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const t = useT()
  const mutate = useProspectsMutation('prospects:import-connections')
  const [file, setFile] = React.useState<File | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [busy, setBusy] = React.useState(false)

  React.useEffect(() => {
    if (!open) {
      setFile(null)
      setError(null)
      setBusy(false)
    }
  }, [open])

  const submit = React.useCallback(async () => {
    if (!file || busy) return
    setBusy(true)
    setError(null)
    try {
      const content = await readFileAsText(file)
      const result = await mutate({
        resourceKind: 'prospects.connection',
        resourceId: 'import',
        payload: { size: content.length },
        operation: () => postProspectsAction<ConnectionsImportResult>('/connections/import', { content }),
      })
      flash(
        t('prospects.connections.flash.imported', '{imported} imported, {updated} updated, {matched} matched, {skipped} skipped', {
          imported: result?.imported ?? 0,
          updated: result?.updated ?? 0,
          matched: result?.matched ?? 0,
          skipped: result?.skipped ?? 0,
        }),
        'success',
      )
      onDone()
      onClose()
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('prospects.connections.errors.importFailed', 'Import failed'))
    } finally {
      setBusy(false)
    }
  }, [busy, file, mutate, onClose, onDone, t])

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent
        className="sm:max-w-lg"
        data-testid="prospects-import-connections-dialog"
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault()
            void submit()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('prospects.connections.importTitle', 'Import my LinkedIn connections')}</DialogTitle>
          <DialogDescription>
            {t(
              'prospects.connections.importDescription',
              'Upload your own Connections.csv export from LinkedIn. Only your rows are stored, email addresses are ignored, and you can edit strengths later.',
            )}
          </DialogDescription>
        </DialogHeader>
        <FileUploadArea
          accept=".csv,text/csv"
          multiple={false}
          maxSizeBytes={CONNECTIONS_IMPORT_MAX_BYTES}
          disabled={busy}
          onFilesSelected={(files) => setFile(files[0] ?? null)}
          heading={file ? file.name : t('prospects.import.drop', 'Drop a CSV file or browse')}
        />
        {error ? <ErrorMessage label={error} /> : null}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            {t('prospects.actions.cancel', 'Cancel')}
          </Button>
          <Button type="button" disabled={!file || busy} onClick={() => void submit()}>
            {t('prospects.connections.import', 'Import connections')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
