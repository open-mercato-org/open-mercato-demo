"use client"

import * as React from 'react'
import Link from 'next/link'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, ArchiveRestore, ArrowLeft, FilePlus2, Rocket } from 'lucide-react'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { fetchCrudList } from '@open-mercato/ui/backend/utils/crud'
import { apiCallOrThrow, withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader } from '@open-mercato/ui/backend/utils/optimisticLock'
import { surfaceRecordConflict } from '@open-mercato/ui/backend/conflicts'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { InjectionSpot } from '@open-mercato/ui/backend/injection/InjectionSpot'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { Button } from '@open-mercato/ui/primitives/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@open-mercato/ui/primitives/select'
import { useOrganizationScopeVersion } from '@open-mercato/shared/lib/frontend/useOrganizationScope'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { StrategyListItem } from '../api/strategies/route'
import type { StrategyVersionListItem } from '../api/strategy-versions/route'
import extensionPoints from '../extension-points'
import { PublishVersionDialog } from './PublishVersionDialog'
import { StrategyStatusBadge, VersionStatusBadge } from './StatusBadges'
import { VersionDraftForm } from './VersionDraftForm'
import { VersionReadOnly } from './VersionReadOnly'
import { usePlaybookPermissions } from './usePlaybookFeatures'

const LIST_HREF = '/backend/bizdev/strategies'
const STRATEGIES_PATH = 'bizdev_playbooks/strategies'
const VERSIONS_PATH = 'bizdev_playbooks/strategy-versions'

type GuardContext = {
  formId: string
  resourceKind: string
  resourceId: string
  retryLastMutation: () => Promise<boolean>
}

export type StrategyDetailInjectionContext = {
  strategyId: string
  strategy: StrategyListItem
  currentVersionId: string | null
  selectedVersionId: string | null
}

function pickDefaultVersion(versions: StrategyVersionListItem[]): StrategyVersionListItem | null {
  return versions.find((version) => version.status === 'draft')
    ?? versions.find((version) => version.status === 'published')
    ?? versions[0]
    ?? null
}

export function StrategyDetail({ id }: { id: string }) {
  const t = useT()
  const queryClient = useQueryClient()
  const scopeVersion = useOrganizationScopeVersion()
  const permissions = usePlaybookPermissions()
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const [publishOpen, setPublishOpen] = React.useState(false)
  const [busy, setBusy] = React.useState<'draft' | 'publish' | 'archive' | null>(null)
  const mutationContextId = `bizdev-strategy-${id}`
  const { runMutation, retryLastMutation } = useGuardedMutation<GuardContext>({
    contextId: mutationContextId,
    blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation'),
  })

  const strategyQuery = useQuery<StrategyListItem | null>({
    queryKey: ['bizdev_playbooks', 'strategy', id, scopeVersion],
    queryFn: async () => {
      const data = await fetchCrudList<StrategyListItem>(STRATEGIES_PATH, { ids: id, pageSize: 1 })
      return data?.items?.[0] ?? null
    },
  })
  const versionsQuery = useQuery<StrategyVersionListItem[]>({
    queryKey: ['bizdev_playbooks', 'strategy-versions', id, scopeVersion],
    queryFn: async () => {
      const data = await fetchCrudList<StrategyVersionListItem>(VERSIONS_PATH, { strategyId: id, pageSize: 100, sortField: 'versionNumber', sortDir: 'desc' })
      return data?.items ?? []
    },
  })

  const versions = React.useMemo(() => versionsQuery.data ?? [], [versionsQuery.data])
  const selected = React.useMemo(
    () => versions.find((version) => version.id === selectedId) ?? pickDefaultVersion(versions),
    [selectedId, versions],
  )
  const published = React.useMemo(() => versions.find((version) => version.status === 'published') ?? null, [versions])
  const draft = React.useMemo(() => versions.find((version) => version.status === 'draft') ?? null, [versions])

  const reload = React.useCallback(async () => {
    await queryClient.invalidateQueries({ queryKey: ['bizdev_playbooks'] })
  }, [queryClient])

  const runGuarded = React.useCallback(async <TResult,>(
    kind: 'draft' | 'publish' | 'archive',
    resourceKind: string,
    resourceId: string,
    operation: () => Promise<TResult>,
  ): Promise<TResult | null> => {
    setBusy(kind)
    try {
      return await runMutation({
        operation,
        mutationPayload: { id: resourceId },
        context: { formId: mutationContextId, resourceKind, resourceId, retryLastMutation },
      })
    } catch (error) {
      if (surfaceRecordConflict(error, t, { onRefresh: () => void reload() })) return null
      flash(error instanceof Error && error.message ? error.message : t('bizdev_playbooks.errors.unexpected', 'Unexpected error'), 'error')
      return null
    } finally {
      setBusy(null)
    }
  }, [mutationContextId, reload, retryLastMutation, runMutation, t])

  const handleCreateDraft = React.useCallback(async () => {
    const result = await runGuarded('draft', 'bizdev_playbooks.strategy', id, () =>
      apiCallOrThrow<{ version?: { id?: string } }>(`/api/bizdev_playbooks/strategies/${id}/versions`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({}),
      }, { errorMessage: t('bizdev_playbooks.errors.createDraft', 'Failed to create a draft') }),
    )
    if (!result) return
    flash(t('bizdev_playbooks.version.flash.draftCreated', 'Draft created'), 'success')
    setSelectedId(result.result?.version?.id ?? null)
    await reload()
  }, [id, reload, runGuarded, t])

  const handlePublish = React.useCallback(async (changelog: string | null) => {
    if (!draft) return
    const result = await runGuarded('publish', 'bizdev_playbooks.strategy_version', draft.id, () =>
      withScopedApiRequestHeaders(buildOptimisticLockHeader(draft.updatedAt ?? null), () =>
        apiCallOrThrow(`/api/bizdev_playbooks/strategy-versions/${draft.id}/publish`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ changelog }),
        }, { errorMessage: t('bizdev_playbooks.errors.publish', 'Failed to publish the version') }),
      ),
    )
    if (!result) return
    setPublishOpen(false)
    flash(t('bizdev_playbooks.version.flash.published', 'Version published'), 'success')
    setSelectedId(draft.id)
    await reload()
  }, [draft, reload, runGuarded, t])

  const handleArchive = React.useCallback(async (strategy: StrategyListItem) => {
    const archived = strategy.status !== 'archived'
    const result = await runGuarded('archive', 'bizdev_playbooks.strategy', strategy.id, () =>
      withScopedApiRequestHeaders(buildOptimisticLockHeader(strategy.updatedAt ?? null), () =>
        apiCallOrThrow(`/api/bizdev_playbooks/strategies/${strategy.id}/archive`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ archived }),
        }, { errorMessage: t('bizdev_playbooks.errors.archive', 'Failed to update the strategy') }),
      ),
    )
    if (!result) return
    flash(
      archived
        ? t('bizdev_playbooks.strategies.flash.archived', 'Strategy archived')
        : t('bizdev_playbooks.strategies.flash.restored', 'Strategy restored'),
      'success',
    )
    await reload()
  }, [reload, runGuarded, t])

  if (strategyQuery.isLoading || versionsQuery.isLoading) {
    return <LoadingMessage label={t('bizdev_playbooks.strategies.loading', 'Loading strategy…')} />
  }
  if (strategyQuery.error || versionsQuery.error) {
    return <ErrorMessage label={t('bizdev_playbooks.strategies.errors.load', 'Failed to load strategies')} />
  }
  const strategy = strategyQuery.data
  if (!strategy) {
    return (
      <RecordNotFoundState
        label={t('bizdev_playbooks.strategies.notFound', 'Strategy not found')}
        backHref={LIST_HREF}
        backLabel={t('bizdev_playbooks.strategies.backToList', 'Back to strategies')}
      />
    )
  }

  const injectionContext: StrategyDetailInjectionContext = {
    strategyId: strategy.id,
    strategy,
    currentVersionId: strategy.currentVersionId,
    selectedVersionId: selected?.id ?? null,
  }
  const canEditSelected = Boolean(selected && selected.status === 'draft' && permissions.canManageStrategies)
  const publishButton = draft && permissions.canPublishStrategies ? (
    <Button
      type="button"
      onClick={() => setPublishOpen(true)}
      disabled={busy !== null}
      data-testid="bizdev-open-publish"
    >
      <Rocket className="size-4" aria-hidden />
      {t('bizdev_playbooks.publish.openVersion', 'Publish v{number}…', { number: draft.versionNumber })}
    </Button>
  ) : null

  return (
    <div className="space-y-6" data-testid="bizdev-strategy-detail">
      <Link href={LIST_HREF} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground hover:underline">
        <ArrowLeft className="size-4" aria-hidden />
        {t('bizdev_playbooks.strategies.backToList', 'Back to strategies')}
      </Link>

      <section className="rounded-xl border border-border bg-card p-5" data-testid="bizdev-strategy-hero">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="text-2xl font-semibold">{strategy.name}</h1>
              <StrategyStatusBadge status={strategy.status} />
            </div>
            {strategy.description ? <p className="max-w-3xl text-sm text-muted-foreground">{strategy.description}</p> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <InjectionSpot spotId={extensionPoints.hosts.strategyDetailActions.spotId} context={injectionContext} data={strategy} />
            {permissions.canManageStrategies && !draft ? (
              <Button type="button" variant={published ? 'outline' : 'default'} onClick={handleCreateDraft} disabled={busy !== null} data-testid="bizdev-new-draft">
                <FilePlus2 className="size-4" aria-hidden />
                {busy === 'draft'
                  ? t('bizdev_playbooks.version.creatingDraft', 'Creating draft…')
                  : t('bizdev_playbooks.version.newDraft', 'New draft version')}
              </Button>
            ) : null}
            {permissions.canManageStrategies ? (
              <Button type="button" variant="outline" onClick={() => handleArchive(strategy)} disabled={busy !== null}>
                {strategy.status === 'archived'
                  ? <ArchiveRestore className="size-4" aria-hidden />
                  : <Archive className="size-4" aria-hidden />}
                {strategy.status === 'archived'
                  ? t('bizdev_playbooks.strategies.actions.restore', 'Restore')
                  : t('bizdev_playbooks.strategies.actions.archive', 'Archive')}
              </Button>
            ) : null}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-4 border-t border-border pt-4" data-testid="bizdev-version-bar">
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-sm font-medium">{t('bizdev_playbooks.version.selector', 'Version')}</span>
            <Select value={selected?.id ?? ''} onValueChange={(value) => setSelectedId(value)}>
              <SelectTrigger className="w-56" data-testid="bizdev-version-selector" aria-label={t('bizdev_playbooks.version.selector', 'Version')}>
                <SelectValue placeholder={t('bizdev_playbooks.version.none', 'No versions')} />
              </SelectTrigger>
              <SelectContent>
                {versions.map((version) => (
                  <SelectItem key={version.id} value={version.id} data-testid={`bizdev-version-option-${version.versionNumber}`}>
                    {t('bizdev_playbooks.version.optionLabel', 'v{number} · {status}', {
                      number: version.versionNumber,
                      status: t(`bizdev_playbooks.versionStatus.${version.status}`, version.status),
                    })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {selected ? <VersionStatusBadge status={selected.status} /> : null}
          </div>
          <dl className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
            <div className="flex items-center gap-2">
              <dt className="text-muted-foreground">{t('bizdev_playbooks.version.liveLabel', 'Live')}</dt>
              <dd className="font-medium" data-testid="bizdev-live-version">
                {published
                  ? t('bizdev_playbooks.version.label', 'v{number}', { number: published.versionNumber })
                  : t('bizdev_playbooks.strategies.noPublishedVersion', 'Not published')}
                {published?.publishedAt ? (
                  <span className="ml-2 font-normal text-muted-foreground">
                    {t('bizdev_playbooks.version.since', 'since {date}', { date: new Date(published.publishedAt).toLocaleDateString() })}
                  </span>
                ) : null}
              </dd>
            </div>
            <div className="flex items-center gap-2">
              <dt className="text-muted-foreground">{t('bizdev_playbooks.version.draftLabel', 'Draft')}</dt>
              <dd className="font-medium">
                {draft
                  ? t('bizdev_playbooks.version.label', 'v{number}', { number: draft.versionNumber })
                  : t('bizdev_playbooks.version.noDraft', 'None')}
                {draft?.updatedAt ? (
                  <span className="ml-2 font-normal text-muted-foreground">
                    {t('bizdev_playbooks.version.editedOn', 'edited {date}', { date: new Date(draft.updatedAt).toLocaleDateString() })}
                  </span>
                ) : null}
              </dd>
            </div>
          </dl>
          {publishButton ? <div className="ml-auto">{publishButton}</div> : null}
        </div>
      </section>

      <InjectionSpot spotId={extensionPoints.hosts.strategyDetailActivity.spotId} context={injectionContext} data={strategy} />

      {selected ? (
        canEditSelected ? (
          <VersionDraftForm
            version={selected}
            title={t('bizdev_playbooks.version.draftTitle', 'Draft v{number}', { number: selected.versionNumber })}
            onSaved={() => void reload()}
          />
        ) : (
          <section className="rounded-xl border border-border bg-card p-5">
            <VersionReadOnly version={selected} />
          </section>
        )
      ) : (
        <p className="rounded-xl border border-dashed border-border p-5 text-sm text-muted-foreground">{t('bizdev_playbooks.version.none', 'No versions')}</p>
      )}

      {draft ? (
        <PublishVersionDialog
          open={publishOpen}
          draft={draft}
          published={published}
          submitting={busy === 'publish'}
          onCancel={() => setPublishOpen(false)}
          onConfirm={(changelog) => void handlePublish(changelog)}
        />
      ) : null}
    </div>
  )
}
