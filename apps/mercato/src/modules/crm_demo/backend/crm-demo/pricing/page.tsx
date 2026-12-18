"use client"

import * as React from 'react'
import { Calculator, ChevronDown, Check, Download, FileSpreadsheet, Upload } from 'lucide-react'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { LoadingMessage, ErrorMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { Input } from '@open-mercato/ui/primitives/input'
import { SearchInput } from '@open-mercato/ui/primitives/search-input'
import { Switch } from '@open-mercato/ui/primitives/switch'
import { SegmentedControl, SegmentedControlItem } from '@open-mercato/ui/primitives/segmented-control'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { cn } from '@open-mercato/shared/lib/utils'
import { PANEL_CODES, PANEL_PRODUCTS, type PanelIndex } from '../../../lib/constants'
import type { OrderCalculation } from '../../../lib/types'
import {
  PRICING_PARAMETERS,
  PRICING_SECTIONS,
  isValueInRange,
  parameterDisplayName,
  type PricingParameter,
  type PricingRules,
  type PricingSection,
} from '../../../lib/pricing/definitions'
import { ANNA_REQUEST, calculateQuote, readPricingBreakdown, validatePricingRules } from '../../../lib/pricing/calculate'
import { EXAMPLE_SHORT_CSV, exportRulesCsv } from '../../../lib/pricing/csv'

type PricingSettingsResponse = {
  rules: PricingRules
  rulesVersion: number
  defaults: PricingRules
  highlightRule: string | null
}

type ImportResponse = {
  format: 'full' | 'short' | null
  rules: PricingRules | null
  changedKeys: string[]
  errors: string[]
  before: OrderCalculation | null
  after: OrderCalculation | null
}

type PreviewView = 'quote' | 'costing' | 'materials'

type MutationContext = { formId: string; resourceKind: string; retryLastMutation: () => Promise<boolean> }

const API_PATH = '/api/crm_demo/settings/pricing'
const MAX_CSV_BYTES = 100000
const KIT_TOGGLES: Array<{ key: string; labelKey: string; fallback: string }> = [
  { key: 'under', labelKey: 'crm_demo.pricing.include.underlay', fallback: 'Underlay' },
  { key: 'chem', labelKey: 'crm_demo.pricing.include.adhesives', fallback: 'Adhesives' },
  { key: 'fix', labelKey: 'crm_demo.pricing.include.fasteners', fallback: 'Fasteners' },
]

const moneyFormatter = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' })
const formatMoney = (value: number) => moneyFormatter.format(value)
const formatNumber = (value: number, digits = 2) =>
  Number(value.toFixed(digits)).toLocaleString('en-IE', { maximumFractionDigits: digits })

function displayValue(parameter: PricingParameter, value: PricingRules[string] | undefined): string {
  if (typeof value !== 'number') return ''
  return parameter.cash ? value.toFixed(2) : String(value)
}

function searchText(section: PricingSection, parameter: PricingParameter): string {
  return [
    section.name,
    section.hint,
    section.id,
    parameterDisplayName(parameter),
    parameter.key,
    parameter.unit,
    parameter.family !== undefined ? PANEL_PRODUCTS[parameter.family] : '',
    /^\d\d$/.test(parameter.key) ? PANEL_CODES[Number(parameter.key[0])] : '',
    ...(parameter.options ?? []),
  ]
    .join(' ')
    .toLowerCase()
}

function sameRules(left: PricingRules, right: PricingRules): boolean {
  return PRICING_PARAMETERS.every((parameter) => left[parameter.key] === right[parameter.key])
}

function downloadText(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function SpecLine({ label, value, info }: { label: string; value: string; info?: string }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-2 last:border-b-0">
      <div className="min-w-0">
        <div className="text-sm">{label}</div>
        {info ? <div className="text-xs text-muted-foreground">{info}</div> : null}
      </div>
      <div className="shrink-0 text-sm font-medium tabular-nums">{value}</div>
    </div>
  )
}

export default function PricingEnginePage() {
  const t = useT()
  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [saved, setSaved] = React.useState<PricingRules | null>(null)
  const [defaults, setDefaults] = React.useState<PricingRules | null>(null)
  const [editing, setEditing] = React.useState<PricingRules | null>(null)
  const [rulesVersion, setRulesVersion] = React.useState(1)
  const [highlightRule, setHighlightRule] = React.useState<string | null>(null)
  const [rawValues, setRawValues] = React.useState<Record<string, string>>({})
  const [query, setQuery] = React.useState('')
  const [closedSections, setClosedSections] = React.useState<Set<string>>(() => new Set())
  const [panel, setPanel] = React.useState<PanelIndex>(0)
  const [view, setView] = React.useState<PreviewView>('quote')
  const [saving, setSaving] = React.useState(false)
  const [importOpen, setImportOpen] = React.useState(false)
  const [importBusy, setImportBusy] = React.useState(false)
  const [importSource, setImportSource] = React.useState<string | null>(null)
  const [importResult, setImportResult] = React.useState<ImportResponse | null>(null)
  const [importMessage, setImportMessage] = React.useState<string | null>(null)
  const fileInputRef = React.useRef<HTMLInputElement | null>(null)

  const { runMutation, retryLastMutation } = useGuardedMutation<MutationContext>({
    contextId: 'crm-demo-pricing-engine',
    blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation'),
  })
  const mutationContext = React.useMemo<MutationContext>(
    () => ({ formId: 'crm-demo-pricing-engine', resourceKind: 'crm_demo.pricing_rules', retryLastMutation }),
    [retryLastMutation],
  )

  const applyResponse = React.useCallback((payload: PricingSettingsResponse) => {
    setSaved(payload.rules)
    setEditing(payload.rules)
    setDefaults(payload.defaults)
    setRulesVersion(payload.rulesVersion)
    setHighlightRule(payload.highlightRule)
    setRawValues({})
  }, [])

  const load = React.useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    try {
      const payload = await readApiResultOrThrow<PricingSettingsResponse>(API_PATH)
      applyResponse(payload)
    } catch (err) {
      setLoadError(err instanceof Error && err.message ? err.message : t('crm_demo.pricing.loadError', 'Could not load the pricing rules.'))
    } finally {
      setLoading(false)
    }
  }, [applyResponse, t])

  React.useEffect(() => {
    void load()
  }, [load])

  React.useEffect(() => {
    const reload = () => {
      void load()
    }
    window.addEventListener('crm-demo:pricing-updated', reload)
    window.addEventListener('crm-demo:reset', reload)
    return () => {
      window.removeEventListener('crm-demo:pricing-updated', reload)
      window.removeEventListener('crm-demo:reset', reload)
    }
  }, [load])

  React.useEffect(() => {
    if (!highlightRule || loading) return
    const handle = window.setTimeout(() => {
      const target = document.querySelector(`[data-pricing-key="${highlightRule}"]`)
      if (target instanceof HTMLElement) target.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }, 150)
    return () => window.clearTimeout(handle)
  }, [highlightRule, loading])

  const invalidKeys = React.useMemo(() => Object.keys(rawValues), [rawValues])
  const configError = React.useMemo(() => {
    if (!editing) return null
    if (invalidKeys.length) return t('crm_demo.pricing.checkFields', 'Check the marked fields. Use the allowed range and increment.')
    return validatePricingRules(editing)
  }, [editing, invalidKeys, t])

  const dirty = Boolean(editing && saved && !sameRules(editing, saved))
  const previewInput = React.useMemo(() => ({ ...ANNA_REQUEST, panel }), [panel])
  const previewRules = configError ? saved : editing
  const preview = React.useMemo(
    () => (previewRules ? calculateQuote(previewInput, previewRules, rulesVersion) : null),
    [previewInput, previewRules, rulesVersion],
  )
  const savedPreview = React.useMemo(
    () => (saved ? calculateQuote(previewInput, saved, rulesVersion) : null),
    [previewInput, saved, rulesVersion],
  )
  const breakdown = preview ? readPricingBreakdown(preview) : null
  const delta = preview && savedPreview ? Math.round((preview.net - savedPreview.net) * 100) / 100 : 0

  const filteredSections = React.useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return PRICING_SECTIONS.map((section, index) => ({
      section,
      index,
      parameters: section.parameters.filter((parameter) => terms.every((term) => searchText(section, parameter).includes(term))),
    })).filter((entry) => entry.parameters.length > 0)
  }, [query])
  const matchCount = filteredSections.reduce((sum, entry) => sum + entry.parameters.length, 0)

  const updateValue = React.useCallback((key: string, value: number | boolean) => {
    setEditing((current) => (current ? { ...current, [key]: value } : current))
  }, [])

  const handleNumberChange = React.useCallback(
    (parameter: PricingParameter, raw: string) => {
      const numeric = Number(raw)
      const valid = raw.trim() !== '' && Number.isFinite(numeric) && isValueInRange(parameter, numeric)
      if (valid) {
        updateValue(parameter.key, parameter.cash ? Math.round(numeric * 100) / 100 : numeric)
        setRawValues((current) => {
          if (!(parameter.key in current)) return current
          const next = { ...current }
          delete next[parameter.key]
          return next
        })
      } else {
        setRawValues((current) => ({ ...current, [parameter.key]: raw }))
      }
    },
    [updateValue],
  )

  const toggleSection = React.useCallback((id: string) => {
    setClosedSections((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }, [])

  const jumpToSection = React.useCallback((id: string) => {
    setQuery('')
    setClosedSections((current) => {
      const next = new Set(current)
      next.delete(id)
      return next
    })
    window.setTimeout(() => {
      document.getElementById(`pricing-section-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }, 50)
  }, [])

  const restoreDefaults = React.useCallback(() => {
    if (!defaults) return
    setEditing({ ...defaults })
    setRawValues({})
    flash(t('crm_demo.pricing.defaultsRestored', 'Defaults restored · Save rules to apply them'), 'info')
  }, [defaults, t])

  const saveRules = React.useCallback(async () => {
    if (!editing || configError || saving) return
    setSaving(true)
    try {
      const payload = await runMutation({
        operation: () =>
          readApiResultOrThrow<PricingSettingsResponse>(API_PATH, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ rules: editing }),
          }),
        context: mutationContext,
        mutationPayload: { rules: editing },
      })
      applyResponse(payload)
      flash(t('crm_demo.pricing.saved', 'Rules saved · The next quote uses them'), 'success')
    } catch (err) {
      flash(err instanceof Error && err.message ? err.message : t('crm_demo.pricing.saveError', 'Could not save the rules.'), 'error')
    } finally {
      setSaving(false)
    }
  }, [applyResponse, configError, editing, mutationContext, runMutation, saving, t])

  const exportRules = React.useCallback(() => {
    if (!editing || configError) return
    downloadText('roofing-pricing-rules.csv', exportRulesCsv(editing))
  }, [configError, editing])

  const openImport = React.useCallback(() => {
    setImportResult(null)
    setImportSource(null)
    setImportMessage(null)
    setImportOpen(true)
  }, [])

  const parseCsv = React.useCallback(
    async (csv: string, source: string) => {
      if (!editing) return
      setImportBusy(true)
      setImportResult(null)
      setImportMessage(null)
      setImportSource(source)
      try {
        const result = await runMutation({
          operation: () =>
            readApiResultOrThrow<ImportResponse>(`${API_PATH}/import`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ csv, base: editing }),
            }),
          context: mutationContext,
          mutationPayload: { source },
        })
        setImportResult(result)
      } catch (err) {
        setImportMessage(err instanceof Error && err.message ? err.message : t('crm_demo.pricing.import.failed', 'Could not read the file. Try another CSV.'))
      } finally {
        setImportBusy(false)
      }
    },
    [editing, mutationContext, runMutation, t],
  )

  const handleFile = React.useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) return
      if (file.size > MAX_CSV_BYTES) {
        setImportResult(null)
        setImportMessage(t('crm_demo.pricing.import.tooLarge', 'Choose a price list smaller than 100 KB.'))
        return
      }
      try {
        const text = await file.text()
        await parseCsv(text, file.name)
      } catch {
        setImportMessage(t('crm_demo.pricing.import.failed', 'Could not read the file. Try another CSV.'))
      }
    },
    [parseCsv, t],
  )

  const applyImport = React.useCallback(() => {
    if (!importResult?.rules) return
    setEditing(importResult.rules)
    setRawValues({})
    setQuery('')
    setPanel(0)
    setView('quote')
    setImportOpen(false)
    flash(t('crm_demo.pricing.import.applied', 'Rates loaded · Save rules to apply them'), 'info')
  }, [importResult, t])

  const handleImportKeyDown = React.useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        applyImport()
      }
    },
    [applyImport],
  )

  if (loading && !editing) {
    return (
      <Page>
        <PageBody>
          <LoadingMessage label={t('crm_demo.pricing.loading', 'Loading pricing rules…')} />
        </PageBody>
      </Page>
    )
  }

  if (loadError || !editing || !saved) {
    return (
      <Page>
        <PageBody>
          <ErrorMessage
            label={loadError ?? t('crm_demo.pricing.loadError', 'Could not load the pricing rules.')}
            action={<Button variant="outline" onClick={() => void load()}>{t('crm_demo.pricing.retry', 'Try again')}</Button>}
          />
        </PageBody>
      </Page>
    )
  }

  const status = configError
    ? t('crm_demo.pricing.status.invalid', 'Check values')
    : dirty
      ? t('crm_demo.pricing.status.dirty', 'Unsaved changes')
      : t('crm_demo.pricing.status.saved', 'Rules saved')

  const renderField = (parameter: PricingParameter) => {
    const value = editing[parameter.key]
    const label = query || parameter.family !== undefined ? parameterDisplayName(parameter) : parameter.label
    const highlighted = highlightRule === parameter.key
    const invalid = parameter.key in rawValues
    let control: React.ReactNode
    if (parameter.type === 'toggle') {
      control = (
        <Switch
          checked={value === true}
          aria-label={parameterDisplayName(parameter)}
          onCheckedChange={(checked) => updateValue(parameter.key, checked)}
        />
      )
    } else if (parameter.type === 'select') {
      control = (
        <Select value={String(value ?? 0)} onValueChange={(next) => updateValue(parameter.key, Number(next))}>
          <SelectTrigger size={36} aria-label={parameterDisplayName(parameter)}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(parameter.options ?? []).map((option, index) => (
              <SelectItem key={option} value={String(index)}>
                {option}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )
    } else {
      control = (
        <Input
          type="number"
          inputMode="decimal"
          step={parameter.step}
          min={parameter.min}
          max={parameter.max}
          aria-label={parameterDisplayName(parameter)}
          aria-invalid={invalid || undefined}
          value={rawValues[parameter.key] ?? displayValue(parameter, value)}
          onChange={(event) => handleNumberChange(parameter, event.target.value)}
          leading={parameter.cash ? <span className="text-sm text-muted-foreground">€</span> : undefined}
          trailing={parameter.unit ? <span className="text-xs text-muted-foreground">{parameter.unit}</span> : undefined}
          inputClassName="tabular-nums"
        />
      )
    }
    return (
      <label
        key={parameter.key}
        data-pricing-key={parameter.key}
        title={parameterDisplayName(parameter)}
        className={cn(
          'flex flex-col gap-1.5 rounded-lg p-1',
          parameter.type === 'toggle' && 'flex-row items-center justify-between gap-3',
          highlighted && 'ring-2 ring-ring ring-offset-2 ring-offset-background',
        )}
      >
        <span className="text-xs text-muted-foreground">{label}</span>
        {control}
      </label>
    )
  }

  const quoteLines = preview?.lines ?? []

  return (
    <Page>
      <PageHeader
        title={t('crm_demo.pricing.title', 'Pricing engine')}
        description={t('crm_demo.pricing.count', '{parameters} parameters · {sections} sections', {
          parameters: PRICING_PARAMETERS.length,
          sections: PRICING_SECTIONS.length,
        })}
        actions={
          <>
            <Button variant="outline" onClick={openImport}>
              <Upload />
              {t('crm_demo.pricing.actions.import', 'Import CSV')}
            </Button>
            <Button variant="outline" onClick={exportRules} disabled={Boolean(configError)}>
              <Download />
              {t('crm_demo.pricing.actions.export', 'Export rules')}
            </Button>
            <Button variant="ghost" onClick={restoreDefaults}>
              {t('crm_demo.pricing.actions.restore', 'Restore defaults')}
            </Button>
            <Button onClick={() => void saveRules()} disabled={!dirty || Boolean(configError) || saving}>
              <Check />
              {t('crm_demo.pricing.actions.save', 'Save rules')}
            </Button>
          </>
        }
      />
      <PageBody>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder={t('crm_demo.pricing.searchPlaceholder', 'Search parameters, SKUs or units')}
            aria-label={t('crm_demo.pricing.search', 'Search parameters')}
            className="sm:max-w-sm"
          />
          <div className="sm:w-72">
            <Select value="" onValueChange={jumpToSection}>
              <SelectTrigger size={36} aria-label={t('crm_demo.pricing.jump', 'Jump to section')}>
                <SelectValue
                  placeholder={t('crm_demo.pricing.allSections', 'All {count} sections', { count: PRICING_SECTIONS.length })}
                />
              </SelectTrigger>
              <SelectContent>
                {PRICING_SECTIONS.map((section, index) => (
                  <SelectItem key={section.id} value={section.id}>
                    {`${String(index + 1).padStart(2, '0')} · ${section.name}`}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <span className={cn('text-sm sm:ml-auto', configError ? 'text-destructive' : 'text-muted-foreground')} role="status">
            {status}
          </span>
        </div>

        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-3 lg:col-span-2">
            {query ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <span>
                  {t('crm_demo.pricing.matches', '{count} of {total} parameters', { count: matchCount, total: PRICING_PARAMETERS.length })}
                </span>
                <Button variant="link" size="sm" onClick={() => setQuery('')}>
                  {t('crm_demo.pricing.clearSearch', 'Clear search')}
                </Button>
              </div>
            ) : null}
            {filteredSections.length === 0 ? (
              <p className="rounded-lg border border-border p-6 text-sm text-muted-foreground">
                {t('crm_demo.pricing.noMatches', 'No parameters match your search.')}
              </p>
            ) : null}
            {filteredSections.map(({ section, index, parameters }) => {
              const open = Boolean(query) || !closedSections.has(section.id)
              return (
                <section key={section.id} id={`pricing-section-${section.id}`} className="scroll-mt-4 rounded-lg border border-border bg-card">
                  <button
                    type="button"
                    className="flex w-full items-center gap-4 px-5 py-4 text-left"
                    aria-expanded={open}
                    onClick={() => toggleSection(section.id)}
                  >
                    <span className="text-xs font-medium tabular-nums text-muted-foreground">{String(index + 1).padStart(2, '0')}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-semibold">{section.name}</span>
                      <span className="block text-xs text-muted-foreground">{section.hint}</span>
                    </span>
                    <span className="text-xs tabular-nums text-muted-foreground">{parameters.length}</span>
                    <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')} aria-hidden="true" />
                  </button>
                  {open ? (
                    <div className="border-t border-border px-5 py-4">
                      <div className="grid gap-x-4 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">{parameters.map(renderField)}</div>
                      {section.toggle ? (
                        <p className="mt-3 text-xs text-muted-foreground">
                          {editing[section.toggle]
                            ? t('crm_demo.pricing.optionIncluded', 'Included in this estimate. Full packs are billed.')
                            : t('crm_demo.pricing.optionExcluded', 'Excluded from the quote. Enable this group to include the configured items.')}
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                </section>
              )
            })}
          </div>

          <aside className="lg:col-span-1">
            <div className="space-y-4 rounded-lg border border-border bg-card p-5 lg:sticky lg:top-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-semibold">{t('crm_demo.pricing.preview.title', 'Live estimate')}</h2>
                <Calculator className="size-4 text-muted-foreground" aria-hidden="true" />
              </div>
              <p className="text-sm text-muted-foreground">
                {t('crm_demo.pricing.preview.customer', 'Alder Construction · 240 m² · 35°')}
              </p>
              <Select value={String(panel)} onValueChange={(next) => setPanel(Number(next) as PanelIndex)}>
                <SelectTrigger size={36} aria-label={t('crm_demo.pricing.preview.profile', 'Test profile')}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PANEL_PRODUCTS.map((name, index) => (
                    <SelectItem key={name} value={String(index)}>
                      {name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {configError ? (
                <div role="alert" className="rounded-md border border-destructive p-3 text-sm text-destructive">
                  {configError}
                </div>
              ) : null}

              {preview && breakdown ? (
                <>
                  <div>
                    <div className="text-xs text-muted-foreground">{t('crm_demo.pricing.preview.beforeVat', 'Before VAT')}</div>
                    <div className="text-3xl font-semibold tabular-nums">{formatMoney(preview.net)}</div>
                    {delta !== 0 ? (
                      <div className="text-xs text-muted-foreground">
                        {t('crm_demo.pricing.preview.delta', '{amount} vs. saved rules', {
                          amount: `${delta > 0 ? '+' : '−'}${formatMoney(Math.abs(delta))}`,
                        })}
                      </div>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      [t('crm_demo.pricing.preview.panels', 'Panels'), String(breakdown.materials.panelCount)],
                      [t('crm_demo.pricing.preview.coil', 'Coil input'), `${formatNumber(breakdown.materials.feedKg, 0)} kg`],
                      [t('crm_demo.pricing.preview.lineTime', 'Line time'), `${formatNumber(breakdown.costing.minutes, 0)} min`],
                    ].map(([label, value]) => (
                      <div key={label} className="rounded-md bg-muted p-2">
                        <div className="text-xs text-muted-foreground">{label}</div>
                        <div className="text-sm font-medium tabular-nums">{value}</div>
                      </div>
                    ))}
                  </div>
                  <SegmentedControl
                    value={view}
                    onValueChange={(next) => setView(next as PreviewView)}
                    aria-label={t('crm_demo.pricing.preview.view', 'Preview view')}
                    className="w-full"
                  >
                    <SegmentedControlItem value="quote" className="flex-1">{t('crm_demo.pricing.preview.quote', 'Quote')}</SegmentedControlItem>
                    <SegmentedControlItem value="costing" className="flex-1">{t('crm_demo.pricing.preview.costing', 'Costing')}</SegmentedControlItem>
                    <SegmentedControlItem value="materials" className="flex-1">{t('crm_demo.pricing.preview.materials', 'Materials')}</SegmentedControlItem>
                  </SegmentedControl>
                  <div>
                    {view === 'quote'
                      ? quoteLines.map((line, index) => (
                          <SpecLine
                            key={`${line.label}-${index}`}
                            label={line.label}
                            value={formatMoney(line.amount)}
                            info={`${line.qty} ${line.unit} × ${formatMoney(line.unitPrice)}${
                              index === 0
                                ? ` · ${
                                    breakdown.priceBasis === 'factory'
                                      ? t('crm_demo.pricing.preview.basisFactory', 'Factory')
                                      : breakdown.priceBasis === 'volume'
                                        ? t('crm_demo.pricing.preview.basisVolume', 'Volume')
                                        : t('crm_demo.pricing.preview.basisStandard', 'Standard')
                                  }`
                                : ''
                            }`}
                          />
                        ))
                      : null}
                    {view === 'costing' ? (
                      <>
                        <SpecLine label={t('crm_demo.pricing.costing.metal', 'Metal after scrap credit')} value={formatMoney(breakdown.costing.steelCost)} />
                        {panel === 2 ? (
                          <SpecLine label={t('crm_demo.pricing.costing.core', 'Core & bonding')} value={formatMoney(breakdown.costing.coreCost)} />
                        ) : null}
                        <SpecLine label={t('crm_demo.pricing.costing.surface', 'Surface & film')} value={formatMoney(breakdown.costing.finishCost)} />
                        <SpecLine
                          label={t('crm_demo.pricing.costing.conversion', 'Conversion')}
                          value={formatMoney(breakdown.costing.productionCost)}
                          info={t('crm_demo.pricing.costing.batches', '{runs} batch(es) · {minutes} min', {
                            runs: breakdown.costing.runs,
                            minutes: formatNumber(breakdown.costing.minutes, 1),
                          })}
                        />
                        <SpecLine label={t('crm_demo.pricing.costing.overhead', 'Factory overhead')} value={formatMoney(breakdown.costing.overheadCost)} />
                        <SpecLine
                          label={t('crm_demo.pricing.costing.total', 'Total panel cost')}
                          value={formatMoney(breakdown.costing.factoryCost)}
                          info={`${formatMoney(breakdown.costing.unitCost)}/m²`}
                        />
                        <SpecLine
                          label={t('crm_demo.pricing.costing.margin', 'Panel gross margin')}
                          value={`${formatNumber(breakdown.costing.marginPct, 1)}%`}
                          info={
                            breakdown.costing.protectedPrice
                              ? t('crm_demo.pricing.costing.minimumApplied', 'Minimum margin applied')
                              : breakdown.costing.costBased
                                ? t('crm_demo.pricing.costing.costBased', 'Factory cost plus margin')
                                : t('crm_demo.pricing.costing.catalogue', 'Catalogue rate')
                          }
                        />
                      </>
                    ) : null}
                    {view === 'materials' ? (
                      <>
                        <SpecLine
                          label={t('crm_demo.pricing.materials.panels', 'Panels')}
                          value={`${breakdown.materials.panelCount} pcs`}
                          info={t('crm_demo.pricing.materials.cover', '{cover} m² net cover per panel', {
                            cover: formatNumber(breakdown.materials.coverPerPanelM2, 3),
                          })}
                        />
                        <SpecLine
                          label={t('crm_demo.pricing.materials.coil', 'Coil feed')}
                          value={`${formatNumber(breakdown.materials.metres, 1)} m`}
                          info={t('crm_demo.pricing.materials.steel', '{kg} kg purchased steel', { kg: formatNumber(breakdown.materials.feedKg, 1) })}
                        />
                        <SpecLine
                          label={t('crm_demo.pricing.materials.finished', 'Finished panels')}
                          value={`${formatNumber(breakdown.materials.panelKg, 1)} kg`}
                          info={t('crm_demo.pricing.materials.packs', '{packs} packs · {trips} truck(s)', {
                            packs: breakdown.materials.packs,
                            trips: breakdown.materials.trips,
                          })}
                        />
                        {breakdown.materials.bom.length ? (
                          breakdown.materials.bom.map((item) => (
                            <SpecLine
                              key={item.label}
                              label={item.label}
                              value={`${formatNumber(item.qty, 3)} × ${formatMoney(item.unitPrice)}`}
                            />
                          ))
                        ) : (
                          <p className="py-2 text-xs text-muted-foreground">
                            {t('crm_demo.pricing.materials.empty', 'Select accessories below to include them in the material list.')}
                          </p>
                        )}
                      </>
                    ) : null}
                  </div>
                </>
              ) : null}

              <div className="space-y-2 border-t border-border pt-4">
                <div className="text-sm font-medium">{t('crm_demo.pricing.include.title', 'Include in quote')}</div>
                <div className="flex flex-wrap gap-4">
                  {KIT_TOGGLES.map((toggle) => (
                    <label key={toggle.key} className="flex items-center gap-2 text-sm">
                      <Switch
                        checked={editing[toggle.key] === true}
                        onCheckedChange={(checked) => {
                          updateValue(toggle.key, checked)
                          if (checked && view === 'costing') setView('quote')
                        }}
                      />
                      {t(toggle.labelKey, toggle.fallback)}
                    </label>
                  ))}
                </div>
                {breakdown ? (
                  <p className="text-xs text-muted-foreground">
                    {t('crm_demo.pricing.include.takeoff', 'Takeoff · {rolls} rolls · {tubes} cartridges', {
                      rolls: breakdown.materials.rollCount,
                      tubes: breakdown.materials.tubes,
                    })}
                  </p>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                {panel === 0
                  ? t('crm_demo.pricing.preview.note', 'Saved rules apply to the next quote. Issued quotes keep their prices.')
                  : t('crm_demo.pricing.preview.testProfile', 'Test profile only. Anna’s request specifies standing seam steel.')}
              </p>
              <div className="text-xs text-muted-foreground">
                {t('crm_demo.pricing.version', 'Rules version {version}', { version: rulesVersion })}
              </div>
            </div>
          </aside>
        </div>
      </PageBody>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent onKeyDown={handleImportKeyDown}>
          <DialogHeader>
            <DialogTitle>{t('crm_demo.pricing.import.title', 'Import price list')}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {t(
                'crm_demo.pricing.import.description',
                'Import all {count} parameters from Export rules, or use the five-row price list below to update base rates only. Prices are in EUR before VAT.',
                { count: PRICING_PARAMETERS.length },
              )}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={importBusy} onClick={() => void parseCsv(EXAMPLE_SHORT_CSV, t('crm_demo.pricing.import.exampleSource', 'Example CSV'))}>
                <FileSpreadsheet />
                {t('crm_demo.pricing.import.useExample', 'Use example CSV')}
              </Button>
              <Button variant="outline" disabled={importBusy} onClick={() => fileInputRef.current?.click()}>
                <Upload />
                {t('crm_demo.pricing.import.chooseFile', 'Choose CSV file')}
              </Button>
              <input ref={fileInputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(event) => void handleFile(event)} />
            </div>
            <div role="status" className="rounded-md border border-border bg-muted p-3 text-sm">
              {importBusy ? (
                <span className="text-muted-foreground">{t('crm_demo.pricing.import.reading', 'Reading the price list…')}</span>
              ) : importMessage ? (
                <span className="text-destructive">{importMessage}</span>
              ) : importResult ? (
                importResult.rules ? (
                  <div className="space-y-1">
                    <div className="font-medium">
                      {importResult.format === 'full'
                        ? t('crm_demo.pricing.import.fullMatched', '{source} · {count} parameters matched', {
                            source: importSource ?? '',
                            count: PRICING_PARAMETERS.length,
                          })
                        : t('crm_demo.pricing.import.shortMatched', '{source} · 5 rates matched', { source: importSource ?? '' })}
                    </div>
                    {importResult.before && importResult.after ? (
                      <p className="text-muted-foreground">
                        {t('crm_demo.pricing.import.change', 'Example quote changes from {before} to {after}. Apply to the editor and save the rules.', {
                          before: formatMoney(importResult.before.net),
                          after: formatMoney(importResult.after.net),
                        })}
                      </p>
                    ) : null}
                  </div>
                ) : (
                  <ul className="space-y-1 text-destructive">
                    {importResult.errors.map((error) => (
                      <li key={error}>{error}</li>
                    ))}
                  </ul>
                )
              ) : (
                <pre className="whitespace-pre-wrap font-mono text-xs text-muted-foreground">{EXAMPLE_SHORT_CSV.trim()}</pre>
              )}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>
              {t('crm_demo.pricing.import.cancel', 'Cancel')}
            </Button>
            <Button onClick={applyImport} disabled={!importResult?.rules}>
              {t('crm_demo.pricing.import.apply', 'Apply to editor')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Page>
  )
}
