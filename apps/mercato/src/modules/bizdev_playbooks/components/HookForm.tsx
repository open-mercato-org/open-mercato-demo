"use client"

import * as React from 'react'
import { useRouter } from 'next/navigation'
import { CrudForm, type CrudField, type CrudFormGroup } from '@open-mercato/ui/backend/CrudForm'
import { ErrorMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { createCrud, deleteCrud, fetchCrudList, updateCrud } from '@open-mercato/ui/backend/utils/crud'
import { apiCallOrThrow, withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader } from '@open-mercato/ui/backend/utils/optimisticLock'
import { createCrudFormError } from '@open-mercato/ui/backend/utils/serverErrors'
import { surfaceRecordConflict } from '@open-mercato/ui/backend/conflicts'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { withFlash } from '@open-mercato/ui/backend/utils/flash'
import { Button } from '@open-mercato/ui/primitives/button'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { HookListItem } from '../api/hooks/route'
import { LIMITS, type HookStatus } from '../data/validators'
import { collectGoLiveIssues } from '../lib/hookRules'
import extensionPoints from '../extension-points'
import { ChannelsEditor, ConditionEditor, FiguresEditor, TemplateEditor, readCondition, readFigureRows } from './HookEditors'
import { HookStatusBadge } from './StatusBadges'
import { TestMatchPanel } from './TestMatchPanel'
import { usePlaybookPermissions } from './usePlaybookFeatures'
import { useStrategyOptions, type StrategyOption } from './useStrategyOptions'

const ENTITY_ID = extensionPoints.hosts.hookForm.entityId.replace('.', ':')
const LIST_HREF = '/backend/bizdev/hooks'
const API_PATH = 'bizdev_playbooks/hooks'
const GLOBAL_VALUE = ''

type Translate = ReturnType<typeof useT>

export type HookFormValues = {
  id?: string
  title: string
  strategyId: string
  caseSummary: string
  publishedCaseUrl: string
  publishedFigures: unknown
  messageTemplate: string
  channels: unknown
  useWhen: unknown
  dontUseWhen: unknown
  priority: string | number
  status?: HookStatus
  updatedAt?: string | null
}

const EMPTY_VALUES: HookFormValues = {
  title: '',
  strategyId: GLOBAL_VALUE,
  caseSummary: '',
  publishedCaseUrl: '',
  publishedFigures: [],
  messageTemplate: '',
  channels: ['linkedin_dm', 'email'],
  useWhen: null,
  dontUseWhen: null,
  priority: 0,
}

export function toHookFormValues(item: HookListItem): HookFormValues {
  return {
    id: item.id,
    title: item.title,
    strategyId: item.strategyId ?? GLOBAL_VALUE,
    caseSummary: item.caseSummary ?? '',
    publishedCaseUrl: item.publishedCaseUrl ?? '',
    publishedFigures: item.publishedFigures.map((figure) => ({ ...figure, unit: figure.unit ?? '' })),
    messageTemplate: item.messageTemplate ?? '',
    channels: [...item.channels],
    useWhen: item.useWhen,
    dontUseWhen: item.dontUseWhen,
    priority: item.priority,
    status: item.status,
    updatedAt: item.updatedAt,
  }
}

function emptyToNull(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length ? trimmed : null
}

export function buildHookPayload(values: Partial<HookFormValues>, t: Translate): Record<string, unknown> {
  const figures = readFigureRows(values.publishedFigures)
  if (figures.some((figure) => !figure.key.trim() || !figure.label.trim() || !figure.value.trim())) {
    const message = t('bizdev_playbooks.errors.figureIncomplete', 'Every figure needs a key, a label and a value.')
    throw createCrudFormError(message, { publishedFigures: message })
  }
  const priority = Number(values.priority)
  return {
    ...(values.id ? { id: values.id } : {}),
    title: values.title?.trim() ?? '',
    strategyId: values.strategyId ? values.strategyId : null,
    caseSummary: emptyToNull(values.caseSummary),
    publishedCaseUrl: emptyToNull(values.publishedCaseUrl),
    publishedFigures: figures.map((figure) => ({
      key: figure.key.trim(),
      label: figure.label.trim(),
      value: figure.value.trim(),
      unit: figure.unit.trim() || null,
    })),
    messageTemplate: emptyToNull(values.messageTemplate),
    channels: Array.isArray(values.channels) ? values.channels : [],
    useWhen: readCondition(values.useWhen),
    dontUseWhen: readCondition(values.dontUseWhen),
    priority: Number.isFinite(priority) ? Math.round(priority) : 0,
  }
}

function useHookFields(t: Translate, strategyOptions: StrategyOption[]): CrudField[] {
  return React.useMemo<CrudField[]>(() => [
    { id: 'title', label: t('bizdev_playbooks.hooks.fields.title', 'Title'), type: 'text', required: true, maxLength: LIMITS.hookTitle },
    {
      id: 'strategyId',
      label: t('bizdev_playbooks.hooks.fields.strategy', 'Strategy'),
      type: 'select',
      options: [{ value: GLOBAL_VALUE, label: t('bizdev_playbooks.hooks.global', 'Global') }, ...strategyOptions],
      description: t('bizdev_playbooks.hooks.help.strategy', 'Global hooks apply to every strategy.'),
    },
    {
      id: 'caseSummary',
      label: t('bizdev_playbooks.hooks.fields.caseSummary', 'Case summary'),
      type: 'textarea',
      rows: 4,
      maxLength: LIMITS.caseSummary,
      showCount: true,
    },
    {
      id: 'publishedCaseUrl',
      label: t('bizdev_playbooks.hooks.fields.publishedCaseUrl', 'Published case URL'),
      type: 'text',
      maxLength: LIMITS.caseUrl,
      placeholder: 'https://',
      description: t('bizdev_playbooks.hooks.help.publishedCaseUrl', 'Required to go Live.'),
    },
    {
      id: 'publishedFigures',
      label: t('bizdev_playbooks.hooks.fields.publishedFigures', 'Published figures'),
      type: 'custom',
      rendersOwnError: true,
      component: FiguresEditor,
      description: t('bizdev_playbooks.hooks.help.publishedFigures', 'Only labelled, published numbers may appear in a message.'),
    },
    {
      id: 'messageTemplate',
      label: t('bizdev_playbooks.hooks.fields.messageTemplate', 'Message template'),
      type: 'custom',
      rendersOwnError: true,
      component: TemplateEditor,
    },
    {
      id: 'channels',
      label: t('bizdev_playbooks.hooks.fields.channels', 'Allowed channels'),
      type: 'custom',
      rendersOwnError: true,
      component: ChannelsEditor,
    },
    { id: 'priority', label: t('bizdev_playbooks.hooks.fields.priority', 'Priority'), type: 'number' },
    {
      id: 'useWhen',
      label: t('bizdev_playbooks.hooks.fields.useWhen', 'Use when'),
      type: 'custom',
      rendersOwnError: true,
      component: ConditionEditor,
    },
    {
      id: 'dontUseWhen',
      label: t('bizdev_playbooks.hooks.fields.dontUseWhen', "Don't use when"),
      type: 'custom',
      rendersOwnError: true,
      component: ConditionEditor,
    },
  ], [strategyOptions, t])
}

function useHookGroups(t: Translate, extraGroups: CrudFormGroup[]): CrudFormGroup[] {
  return React.useMemo<CrudFormGroup[]>(() => [
    { id: 'case', title: t('bizdev_playbooks.hooks.groups.case', 'Case'), column: 1, fields: ['title', 'strategyId', 'caseSummary', 'publishedCaseUrl', 'publishedFigures'] },
    { id: 'message', title: t('bizdev_playbooks.hooks.groups.message', 'Message'), column: 1, fields: ['messageTemplate', 'channels', 'priority'] },
    { id: 'rules', title: t('bizdev_playbooks.hooks.groups.rules', 'Rules'), column: 1, fields: ['useWhen', 'dontUseWhen'] },
    ...extraGroups,
  ], [extraGroups, t])
}

export function HookCreateForm() {
  const t = useT()
  const router = useRouter()
  const { options } = useStrategyOptions()
  const fields = useHookFields(t, options)
  const groups = useHookGroups(t, [])
  return (
    <CrudForm<HookFormValues>
      title={t('bizdev_playbooks.hooks.create.title', 'New hook')}
      titleHeadingLevel={1}
      backHref={LIST_HREF}
      cancelHref={LIST_HREF}
      entityId={ENTITY_ID}
      fields={fields}
      groups={groups}
      initialValues={EMPTY_VALUES}
      submitLabel={t('bizdev_playbooks.hooks.create.submit', 'Create hook')}
      onSubmit={async (values) => {
        const call = await createCrud<{ id?: string }>(API_PATH, buildHookPayload(values, t))
        flash(t('bizdev_playbooks.hooks.flash.created', 'Hook created as draft'), 'success')
        const createdId = call.result?.id
        router.push(createdId ? `${LIST_HREF}/${createdId}` : LIST_HREF)
      }}
    />
  )
}

type GuardContext = {
  formId: string
  resourceKind: string
  resourceId: string
  retryLastMutation: () => Promise<boolean>
}

export function HookEditForm({ id }: { id: string }) {
  const t = useT()
  const permissions = usePlaybookPermissions()
  const { options } = useStrategyOptions()
  const fields = useHookFields(t, options)
  const [initial, setInitial] = React.useState<HookFormValues | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [notFound, setNotFound] = React.useState(false)
  const [reloadToken, setReloadToken] = React.useState(0)
  const [changingStatus, setChangingStatus] = React.useState(false)
  const [missing, setMissing] = React.useState<string[]>([])
  const mutationContextId = `bizdev-hook-${id}`
  const { runMutation, retryLastMutation } = useGuardedMutation<GuardContext>({
    contextId: mutationContextId,
    blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation'),
  })

  React.useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setLoadError(null)
      setNotFound(false)
      try {
        const data = await fetchCrudList<HookListItem>(API_PATH, { ids: id, pageSize: 1 })
        const item = data?.items?.[0]
        if (!item) {
          if (!cancelled) setNotFound(true)
          return
        }
        if (!cancelled) setInitial(toHookFormValues(item))
      } catch (error: unknown) {
        if (cancelled) return
        if ((error as { status?: number }).status === 404) setNotFound(true)
        else setLoadError(error instanceof Error && error.message ? error.message : t('bizdev_playbooks.hooks.errors.load', 'Failed to load hooks'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => {
      cancelled = true
    }
  }, [id, reloadToken, t])

  const changeStatus = React.useCallback(async (status: HookStatus) => {
    if (!initial) return
    setChangingStatus(true)
    setMissing([])
    try {
      await runMutation({
        operation: () => withScopedApiRequestHeaders(
          buildOptimisticLockHeader(initial.updatedAt ?? null),
          () => apiCallOrThrow(`/api/bizdev_playbooks/hooks/${id}/status`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ status }),
          }, { errorMessage: t('bizdev_playbooks.errors.hookStatus', 'Failed to change the hook status') }),
        ),
        mutationPayload: { id, status },
        context: { formId: mutationContextId, resourceKind: 'bizdev_playbooks.hook', resourceId: id, retryLastMutation },
      })
      flash(t(`bizdev_playbooks.hooks.flash.status.${status}`, 'Hook status updated'), 'success')
      setReloadToken((token) => token + 1)
    } catch (error) {
      if (surfaceRecordConflict(error, t, { onRefresh: () => setReloadToken((token) => token + 1) })) return
      flash(error instanceof Error && error.message ? error.message : t('bizdev_playbooks.errors.hookStatus', 'Failed to change the hook status'), 'error')
    } finally {
      setChangingStatus(false)
    }
  }, [id, initial, mutationContextId, retryLastMutation, runMutation, t])

  const handleGoLive = React.useCallback(async () => {
    if (!initial) return
    const issues = collectGoLiveIssues({
      publishedCaseUrl: initial.publishedCaseUrl,
      publishedFigures: readFigureRows(initial.publishedFigures).map((figure) => ({
        key: figure.key,
        label: figure.label,
        value: figure.value,
        unit: figure.unit || null,
      })),
      messageTemplate: initial.messageTemplate,
      channels: Array.isArray(initial.channels) ? initial.channels.filter((entry): entry is string => typeof entry === 'string') : [],
      useWhen: readCondition(initial.useWhen),
    })
    if (issues.length) {
      setMissing(issues)
      return
    }
    await changeStatus('live')
  }, [changeStatus, initial])

  const statusGroup = React.useMemo<CrudFormGroup>(() => ({
    id: 'status',
    title: t('bizdev_playbooks.hooks.groups.status', 'Status'),
    column: 2,
    component: () => (
      <div className="space-y-3 text-sm" data-testid="bizdev-hook-status">
        {initial?.status ? <HookStatusBadge status={initial.status} /> : null}
        <p className="text-muted-foreground">
          {t('bizdev_playbooks.hooks.statusHelp', 'Only Live hooks are used in messages. Editing the rules or figures of a Live hook sets it back to draft.')}
        </p>
        {missing.length ? (
          <ul className="list-disc space-y-1 pl-5 text-status-error-text" data-testid="bizdev-hook-missing">
            {missing.map((item) => (
              <li key={item}>{t(`bizdev_playbooks.hooks.missing.${item.split(':')[0]}`, item, { detail: item.split(':').slice(1).join(':') })}</li>
            ))}
          </ul>
        ) : null}
        {permissions.canPublishHooks && initial ? (
          <div className="flex flex-wrap gap-2">
            {initial.status !== 'live' ? (
              <Button type="button" onClick={handleGoLive} disabled={changingStatus} data-testid="bizdev-hook-go-live">
                {t('bizdev_playbooks.hooks.actions.goLive', 'Go live')}
              </Button>
            ) : null}
            {initial.status === 'live' ? (
              <Button type="button" variant="outline" onClick={() => changeStatus('retired')} disabled={changingStatus}>
                {t('bizdev_playbooks.hooks.actions.retire', 'Retire')}
              </Button>
            ) : null}
            {initial.status !== 'draft' ? (
              <Button type="button" variant="outline" onClick={() => changeStatus('draft')} disabled={changingStatus}>
                {t('bizdev_playbooks.hooks.actions.toDraft', 'Back to draft')}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    ),
  }), [changeStatus, changingStatus, handleGoLive, initial, missing, permissions.canPublishHooks, t])

  const testGroup = React.useMemo<CrudFormGroup>(() => ({
    id: 'testMatch',
    title: t('bizdev_playbooks.match.title', 'Test match'),
    column: 2,
    component: () => <TestMatchPanel focusHookId={id} defaultStrategyId={initial?.strategyId || null} />,
  }), [id, initial?.strategyId, t])

  const extraGroups = React.useMemo(() => [statusGroup, testGroup], [statusGroup, testGroup])
  const groups = useHookGroups(t, extraGroups)
  const deleteRedirect = React.useMemo(() => withFlash(LIST_HREF, t('bizdev_playbooks.hooks.flash.deleted', 'Hook deleted'), 'success'), [t])

  if (notFound) {
    return (
      <RecordNotFoundState
        label={t('bizdev_playbooks.hooks.notFound', 'Hook not found')}
        backHref={LIST_HREF}
        backLabel={t('bizdev_playbooks.hooks.backToList', 'Back to the hook library')}
      />
    )
  }
  if (loadError) return <ErrorMessage label={loadError} />

  return (
    <CrudForm<HookFormValues>
      key={`${id}-${initial?.updatedAt ?? 'loading'}`}
      title={initial?.title || t('bizdev_playbooks.hooks.edit.title', 'Edit hook')}
      titleHeadingLevel={1}
      backHref={LIST_HREF}
      cancelHref={LIST_HREF}
      entityId={ENTITY_ID}
      fields={fields}
      groups={groups}
      initialValues={initial ?? { ...EMPTY_VALUES, id, updatedAt: null }}
      isLoading={loading}
      loadingMessage={t('bizdev_playbooks.hooks.loading', 'Loading hook…')}
      submitLabel={t('bizdev_playbooks.hooks.edit.submit', 'Save hook')}
      readOnly={!permissions.isLoading && !permissions.canManageHooks}
      deleteVisible={permissions.canManageHooks && initial?.status !== 'live'}
      deleteRedirect={deleteRedirect}
      onSubmit={async (values) => {
        const call = await updateCrud<{ demotedToDraft?: boolean }>(API_PATH, buildHookPayload({ ...values, id }, t))
        flash(
          call.result?.demotedToDraft
            ? t('bizdev_playbooks.hooks.flash.demoted', 'Saved. The hook rules changed, so it is back in draft.')
            : t('bizdev_playbooks.hooks.flash.saved', 'Hook saved'),
          'success',
        )
        setReloadToken((token) => token + 1)
      }}
      onDelete={async () => {
        await deleteCrud(API_PATH, id)
      }}
    />
  )
}
