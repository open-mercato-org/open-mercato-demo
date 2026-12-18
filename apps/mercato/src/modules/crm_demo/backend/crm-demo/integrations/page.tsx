"use client"

import * as React from 'react'
import { Check, Plus, X } from 'lucide-react'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { apiCall, readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { LoadingMessage, ErrorMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { SearchInput } from '@open-mercato/ui/primitives/search-input'
import { SegmentedControl, SegmentedControlItem } from '@open-mercato/ui/primitives/segmented-control'
import { cn } from '@open-mercato/shared/lib/utils'
import { AppLogo } from '../../../components/suiteIcons'
import {
  INTEGRATION_APPS,
  INTEGRATION_CATEGORIES,
  type IntegrationApp,
  type IntegrationState,
  type IntegrationStates,
} from '../../../lib/integrationsCatalog'

type StateFilter = 'all' | 'added' | 'connected'
type IntegrationsResponse = { states: IntegrationStates; connected: number; added: number }
type MutationContext = { formId: string; resourceKind: string; retryLastMutation: () => Promise<boolean> }

const FORM_ID = 'crm-demo-integrations'
const API_PATH = '/api/crm_demo/integrations'
const ALL_CATEGORIES = '__all__'

function categoryKey(category: string): string {
  return `crm_demo.integrations.categories.${category.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`
}

function AppTile({
  app,
  state,
  busy,
  onChange,
}: {
  app: IntegrationApp
  state: IntegrationState | null
  busy: boolean
  onChange: (app: IntegrationApp, next: IntegrationState | null) => void
}) {
  const t = useT()
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-card p-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-md border border-border bg-background">
        <AppLogo appId={app.id} className="size-6" />
      </span>
      <div className="min-w-0 flex-1">
        <strong className="block truncate text-sm">{app.name}</strong>
        <span className="block truncate text-xs text-muted-foreground">
          {state === 'added'
            ? t('crm_demo.integrations.addedNotConnected', 'Added · Not connected')
            : t(categoryKey(app.category), app.category)}
        </span>
      </div>
      {state === 'added' ? (
        <div className="flex items-center gap-1">
          <Button size="sm" variant="outline" disabled={busy} onClick={() => onChange(app, 'connected')}>
            {t('crm_demo.integrations.connect', 'Connect')}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            disabled={busy}
            aria-label={t('crm_demo.integrations.remove', 'Remove {name} from the workspace', { name: app.name })}
            onClick={() => onChange(app, null)}
          >
            <X />
          </Button>
        </div>
      ) : (
        <Button
          size="icon"
          variant={state === 'connected' ? 'default' : 'outline'}
          aria-pressed={state === 'connected'}
          disabled={busy}
          aria-label={
            state === 'connected'
              ? t('crm_demo.integrations.disconnect', 'Disconnect {name} in demo', { name: app.name })
              : t('crm_demo.integrations.add', 'Connect {name} in demo', { name: app.name })
          }
          onClick={() => onChange(app, state === 'connected' ? 'added' : 'connected')}
        >
          {state === 'connected' ? <Check /> : <Plus />}
        </Button>
      )}
    </div>
  )
}

export default function CrmDemoIntegrationsPage() {
  const t = useT()
  const [states, setStates] = React.useState<IntegrationStates | null>(null)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [search, setSearch] = React.useState('')
  const [category, setCategory] = React.useState(ALL_CATEGORIES)
  const [filter, setFilter] = React.useState<StateFilter>('all')
  const [pending, setPending] = React.useState<string | null>(null)

  const { runMutation, retryLastMutation } = useGuardedMutation<MutationContext>({
    contextId: FORM_ID,
    blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation'),
  })
  const mutationContext = React.useMemo<MutationContext>(
    () => ({ formId: FORM_ID, resourceKind: 'crm_demo.integrations', retryLastMutation }),
    [retryLastMutation],
  )

  const load = React.useCallback(async () => {
    const call = await apiCall<IntegrationsResponse>(API_PATH)
    if (!call.ok || !call.result) {
      setLoadError(t('crm_demo.integrations.loadError', 'Could not load the integrations.'))
      return
    }
    setLoadError(null)
    setStates(call.result.states)
  }, [t])

  React.useEffect(() => {
    void load()
  }, [load])

  const changeState = React.useCallback(
    async (app: IntegrationApp, next: IntegrationState | null) => {
      if (!states || pending) return
      const previous = states
      const optimistic = { ...states }
      if (next) optimistic[app.id] = next
      else delete optimistic[app.id]
      setStates(optimistic)
      setPending(app.id)
      try {
        const payload = await runMutation({
          operation: () =>
            readApiResultOrThrow<IntegrationsResponse>(API_PATH, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ appId: app.id, state: next }),
            }),
          context: mutationContext,
          mutationPayload: { appId: app.id, state: next },
        })
        setStates(payload.states)
        flash(
          next === 'connected'
            ? t('crm_demo.integrations.connected', '{name} connected in demo', { name: app.name })
            : next === 'added'
              ? t('crm_demo.integrations.disconnected', '{name} disconnected in demo', { name: app.name })
              : t('crm_demo.integrations.removed', '{name} removed from the workspace', { name: app.name }),
          'success',
        )
      } catch (err) {
        setStates(previous)
        flash(err instanceof Error && err.message ? err.message : t('crm_demo.integrations.saveError', 'Could not update the integration.'), 'error')
      } finally {
        setPending(null)
      }
    },
    [mutationContext, pending, runMutation, states, t],
  )

  const hits = React.useMemo(() => {
    if (!states) return []
    const query = search.toLowerCase().trim()
    return INTEGRATION_APPS.filter((app) => {
      const state = states[app.id] ?? null
      if (filter === 'connected' && state !== 'connected') return false
      if (filter === 'added' && !state) return false
      if (category !== ALL_CATEGORIES && app.category !== category) return false
      return !query || `${app.name} ${app.category} ${app.id}`.toLowerCase().includes(query)
    })
  }, [category, filter, search, states])

  if (loadError && !states) {
    return (
      <Page>
        <PageBody>
          <ErrorMessage
            label={loadError}
            action={<Button variant="outline" onClick={() => void load()}>{t('crm_demo.integrations.retry', 'Try again')}</Button>}
          />
        </PageBody>
      </Page>
    )
  }
  if (!states) {
    return (
      <Page>
        <PageBody>
          <LoadingMessage label={t('crm_demo.integrations.loading', 'Loading integrations…')} />
        </PageBody>
      </Page>
    )
  }

  const connectedCount = Object.values(states).filter((state) => state === 'connected').length
  const clearFilters = () => {
    setSearch('')
    setCategory(ALL_CATEGORIES)
    setFilter('all')
  }

  return (
    <Page>
      <PageHeader
        title={t('crm_demo.integrations.title', 'Integrations')}
        description={t('crm_demo.integrations.connectedCount', '{count} connected', { count: connectedCount })}
      />
      <PageBody>
        <div className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder={t('crm_demo.integrations.search', 'Search integrations')}
              aria-label={t('crm_demo.integrations.search', 'Search integrations')}
              className="lg:max-w-sm"
            />
            <SegmentedControl
              value={filter}
              onValueChange={(value) => setFilter(value as StateFilter)}
              aria-label={t('crm_demo.integrations.stateFilter', 'Integration state')}
            >
              <SegmentedControlItem value="all">{t('crm_demo.integrations.filter.all', 'All')}</SegmentedControlItem>
              <SegmentedControlItem value="added">{t('crm_demo.integrations.filter.added', 'Added')}</SegmentedControlItem>
              <SegmentedControlItem value="connected">{t('crm_demo.integrations.filter.connected', 'Connected')}</SegmentedControlItem>
            </SegmentedControl>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('crm_demo.integrations.category', 'Integration category')}>
            {[ALL_CATEGORIES, ...INTEGRATION_CATEGORIES].map((entry) => (
              <button
                key={entry}
                type="button"
                aria-pressed={category === entry}
                onClick={() => setCategory(entry)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:shadow-focus',
                  category === entry ? 'border-foreground bg-foreground text-background' : 'border-border bg-card text-muted-foreground hover:text-foreground',
                )}
              >
                {entry === ALL_CATEGORIES
                  ? t('crm_demo.integrations.allCategories', 'All categories')
                  : t(categoryKey(entry), entry)}
              </button>
            ))}
          </div>
          <div className="text-sm text-muted-foreground" aria-live="polite">
            {t('crm_demo.integrations.count', '{shown} of {total} integrations', { shown: hits.length, total: INTEGRATION_APPS.length })}
          </div>
          {hits.length ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
              {hits.map((app) => (
                <AppTile key={app.id} app={app} state={states[app.id] ?? null} busy={pending === app.id} onChange={(entry, next) => void changeState(entry, next)} />
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card px-6 py-10 text-center text-sm text-muted-foreground">
              {t('crm_demo.integrations.empty', 'No matching integrations')}
              <Button variant="outline" onClick={clearFilters}>
                {t('crm_demo.integrations.showAll', 'Show all')}
              </Button>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            {t('crm_demo.integrations.note', 'Demo catalogue – connections are simulated. No account access is requested.')}
          </p>
        </div>
      </PageBody>
    </Page>
  )
}
