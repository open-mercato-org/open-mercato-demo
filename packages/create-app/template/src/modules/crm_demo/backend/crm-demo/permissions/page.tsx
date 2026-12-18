"use client"

import * as React from 'react'
import Link from 'next/link'
import { ChevronRight, KeyRound, ShieldCheck } from 'lucide-react'
import { Page, PageBody, PageHeader } from '@open-mercato/ui/backend/Page'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { apiCall, readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { LoadingMessage, ErrorMessage } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { Badge } from '@open-mercato/ui/primitives/badge'
import { Checkbox } from '@open-mercato/ui/primitives/checkbox'
import { SearchInput } from '@open-mercato/ui/primitives/search-input'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import {
  countPermissions,
  targetIndex,
  toggleRight,
  type PermissionGroup,
  type PermissionLevel,
  type PermissionUser,
} from '../../../lib/permissionsModel'

type UserRow = PermissionUser & { count: number }
type PermissionsResponse = { groups: PermissionGroup[]; users: UserRow[] }
type MutationContext = { formId: string; resourceKind: string; retryLastMutation: () => Promise<boolean> }

const FORM_ID = 'crm-demo-permissions'
const API_PATH = '/api/crm_demo/permissions'
const FIELD_POLICIES_HREF = '/backend/access-scopes/fields'

function initials(name: string): string {
  return name
    .split(' ')
    .map((part) => part[0] ?? '')
    .join('')
}

function Member({ user }: { user: PermissionUser }) {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold" aria-hidden="true">
        {initials(user.name)}
      </span>
      <span className="min-w-0">
        <strong className="block truncate text-sm">{user.name}</strong>
        <span className="block truncate text-xs text-muted-foreground">{user.email}</span>
      </span>
    </span>
  )
}

function RightsDialog({
  user,
  groups,
  saving,
  onCancel,
  onSave,
}: {
  user: UserRow
  groups: PermissionGroup[]
  saving: boolean
  onCancel: () => void
  onSave: (rights: PermissionLevel[]) => void
}) {
  const t = useT()
  const [rights, setRights] = React.useState<PermissionLevel[]>(() => user.rights.slice())
  const total = countPermissions(rights)

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      if (!saving) onSave(rights)
    }
  }

  const levelLabel = (level: 1 | 2) => (level === 1 ? t('crm_demo.permissions.view', 'View') : t('crm_demo.permissions.edit', 'Edit'))

  return (
    <Dialog open onOpenChange={(open) => (!open ? onCancel() : undefined)}>
      <DialogContent onKeyDown={handleKeyDown} className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t('crm_demo.permissions.manage', 'Manage permissions')}</DialogTitle>
        </DialogHeader>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Member user={user} />
            <span className="text-sm text-muted-foreground">
              {user.role} · {user.team}
            </span>
          </div>
          <div className="grid grid-cols-6 items-center border-b border-border pb-2 text-xs font-medium text-muted-foreground">
            <span className="col-span-4">{t('crm_demo.permissions.target', 'Access target')}</span>
            <span className="text-center">{levelLabel(1)}</span>
            <span className="text-center">{levelLabel(2)}</span>
          </div>
          {groups.map((group, groupIndex) => (
            <details key={group.key} open={groupIndex === 0} className="group rounded-lg border border-border">
              <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm font-medium">
                <ChevronRight className="size-4 transition-transform group-open:rotate-90" aria-hidden="true" />
                {t(`crm_demo.permissions.groups.${group.key}`, group.name)}
              </summary>
              <div className="divide-y divide-border border-t border-border">
                {group.targets.map((target, position) => {
                  const key = targetIndex(groupIndex, position)
                  return (
                    <div key={target} className="grid grid-cols-6 items-center px-3 py-2 text-sm">
                      <span className="col-span-4">{target}</span>
                      {([1, 2] as const).map((level) => (
                        <span key={level} className="flex justify-center">
                          <Checkbox
                            checked={rights[key] >= level}
                            aria-label={`${levelLabel(level)} ${group.name} ${target}`}
                            onCheckedChange={(checked) => setRights((prev) => toggleRight(prev, key, level, checked === true))}
                          />
                        </span>
                      ))}
                    </div>
                  )
                })}
              </div>
            </details>
          ))}
          <p className="text-xs text-muted-foreground">
            {t(
              'crm_demo.permissions.dialogNote',
              'Demo only. Editing also enables viewing. These settings illustrate access granularity and do not enforce security.',
            )}
          </p>
        </div>
        <DialogFooter className="items-center sm:justify-between">
          <strong className="text-sm" aria-live="polite">
            {t('crm_demo.permissions.count', '{count} permissions', { count: total })}
          </strong>
          <div className="flex gap-2">
            <Button variant="outline" onClick={onCancel}>
              {t('crm_demo.permissions.cancel', 'Cancel')}
            </Button>
            <Button onClick={() => onSave(rights)} disabled={saving}>
              {t('crm_demo.permissions.save', 'Save changes')}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

export default function CrmDemoPermissionsPage() {
  const t = useT()
  const [data, setData] = React.useState<PermissionsResponse | null>(null)
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [query, setQuery] = React.useState('')
  const [editingId, setEditingId] = React.useState<string | null>(null)
  const [saving, setSaving] = React.useState(false)

  const { runMutation, retryLastMutation } = useGuardedMutation<MutationContext>({
    contextId: FORM_ID,
    blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation'),
  })
  const mutationContext = React.useMemo<MutationContext>(
    () => ({ formId: FORM_ID, resourceKind: 'crm_demo.permissions', retryLastMutation }),
    [retryLastMutation],
  )

  const load = React.useCallback(async () => {
    const call = await apiCall<PermissionsResponse>(API_PATH)
    if (!call.ok || !call.result) {
      setLoadError(t('crm_demo.permissions.loadError', 'Could not load the permissions.'))
      return
    }
    setLoadError(null)
    setData(call.result)
  }, [t])

  React.useEffect(() => {
    void load()
  }, [load])

  const save = React.useCallback(
    async (user: UserRow, rights: PermissionLevel[]) => {
      if (saving) return
      setSaving(true)
      try {
        const payload = await runMutation({
          operation: () =>
            readApiResultOrThrow<PermissionsResponse>(API_PATH, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ userId: user.id, rights }),
            }),
          context: mutationContext,
          mutationPayload: { userId: user.id, rights },
        })
        setData(payload)
        setEditingId(null)
        flash(t('crm_demo.permissions.saved', 'Permissions updated for {name}', { name: user.name }), 'success')
      } catch (err) {
        flash(err instanceof Error && err.message ? err.message : t('crm_demo.permissions.saveError', 'Could not save the permissions.'), 'error')
      } finally {
        setSaving(false)
      }
    },
    [mutationContext, runMutation, saving, t],
  )

  const users = React.useMemo(() => {
    if (!data) return []
    const needle = query.toLowerCase().trim()
    return data.users.filter((user) => !needle || [user.name, user.email, user.role, user.team].join(' ').toLowerCase().includes(needle))
  }, [data, query])

  if (loadError && !data) {
    return (
      <Page>
        <PageBody>
          <ErrorMessage
            label={loadError}
            action={<Button variant="outline" onClick={() => void load()}>{t('crm_demo.permissions.retry', 'Try again')}</Button>}
          />
        </PageBody>
      </Page>
    )
  }
  if (!data) {
    return (
      <Page>
        <PageBody>
          <LoadingMessage label={t('crm_demo.permissions.loading', 'Loading permissions…')} />
        </PageBody>
      </Page>
    )
  }

  const editing = editingId ? data.users.find((user) => user.id === editingId) ?? null : null

  return (
    <Page>
      <PageHeader
        title={t('crm_demo.permissions.title', 'Permissions')}
        description={t('crm_demo.permissions.usersCount', '{count} users', { count: data.users.length })}
        actions={
          <Button variant="outline" asChild>
            <Link href={FIELD_POLICIES_HREF}>
              <ShieldCheck />
              {t('crm_demo.permissions.enforce', 'Enforce with Access scopes → Field policies')}
            </Link>
          </Button>
        }
      />
      <PageBody>
        <div className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder={t('crm_demo.permissions.search', 'Search users, roles or teams')}
              aria-label={t('crm_demo.permissions.search', 'Search users, roles or teams')}
              className="sm:max-w-sm"
            />
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <ShieldCheck className="size-4" aria-hidden="true" />
              {t('crm_demo.permissions.granularity', 'Access by field and cell')}
            </span>
          </div>
          <div className="overflow-hidden rounded-lg border border-border bg-card">
            <div className="hidden grid-cols-12 gap-4 border-b border-border px-4 py-2 text-xs font-medium text-muted-foreground md:grid">
              <span className="col-span-5">{t('crm_demo.permissions.columns.user', 'User')}</span>
              <span className="col-span-3">{t('crm_demo.permissions.columns.role', 'Role')}</span>
              <span className="col-span-2">{t('crm_demo.permissions.columns.team', 'Team')}</span>
              <span className="col-span-2">{t('crm_demo.permissions.columns.access', 'Access')}</span>
            </div>
            {users.map((user) => (
              <button
                key={user.id}
                type="button"
                onClick={() => setEditingId(user.id)}
                className="flex w-full items-center gap-4 border-b border-border px-4 py-3 text-left text-sm transition-colors last:border-b-0 hover:bg-accent focus-visible:outline-none focus-visible:shadow-focus md:grid md:grid-cols-12"
              >
                <span className="min-w-0 flex-1 md:col-span-5">
                  <Member user={user} />
                </span>
                <span className="hidden md:col-span-3 md:block">{user.role}</span>
                <span className="hidden text-muted-foreground md:col-span-2 md:block">{user.team}</span>
                <span className="flex items-center justify-between gap-2 md:col-span-2">
                  <Badge variant="outline" className="gap-1 whitespace-nowrap">
                    <KeyRound className="size-3" aria-hidden="true" />
                    {t('crm_demo.permissions.count', '{count} permissions', { count: user.count })}
                  </Badge>
                  <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                </span>
              </button>
            ))}
            {users.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-muted-foreground">{t('crm_demo.permissions.empty', 'No matching users')}</div>
            ) : null}
          </div>
        </div>
        {editing ? (
          <RightsDialog
            key={editing.id}
            user={editing}
            groups={data.groups}
            saving={saving}
            onCancel={() => setEditingId(null)}
            onSave={(rights) => void save(editing, rights)}
          />
        ) : null}
      </PageBody>
    </Page>
  )
}
