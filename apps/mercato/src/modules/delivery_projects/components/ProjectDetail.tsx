"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Check, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { FormHeader } from '@open-mercato/ui/backend/forms'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { IconButton } from '@open-mercato/ui/primitives/icon-button'
import { Alert, AlertDescription } from '@open-mercato/ui/primitives/alert'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { createCrud, deleteCrud, fetchCrudList, updateCrud } from '@open-mercato/ui/backend/utils/crud'
import { apiCallOrThrow, withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader, extractOptimisticLockConflict } from '@open-mercato/ui/backend/utils/optimisticLock'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { useConfirmDialog } from '@open-mercato/ui/backend/confirm-dialog'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { MEMBER_ROLES, PROJECT_RESOURCE_KIND, PROJECT_STATUSES } from '../data/constants'
import { computeMilestoneProgress, shouldSuggestProjectDone } from '../lib/milestones'
import { MilestoneStatusBadge, ProgressSummary, ProjectStatusBadge, isMilestoneOverdue, todayDateOnly } from './badges'
import { MemberDialog, type MemberFormValues } from './MemberDialog'
import { MilestoneDialog, type MilestoneFormValues } from './MilestoneDialog'
import { useUserLabels } from './userLookup'
import type { MemberListItem, MilestoneListItem, ProjectListItem } from './types'

const LIST_HREF = '/backend/delivery-projects'
const CONTEXT_ID = 'delivery_projects:project-detail'

type DetailState = {
  project: ProjectListItem
  members: MemberListItem[]
  milestones: MilestoneListItem[]
}

type GuardContext = {
  formId: string
  resourceKind: string
  resourceId: string
  retryLastMutation: () => Promise<boolean>
}

function Section({ title, actions, children, testId }: { title: string; actions?: React.ReactNode; children: React.ReactNode; testId?: string }) {
  return (
    <section className="rounded-lg border border-border bg-card p-4" data-testid={testId}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  )
}

export function ProjectDetail({ id }: { id: string }) {
  const t = useT()
  const router = useRouter()
  const { confirm, ConfirmDialogElement } = useConfirmDialog()
  const [state, setState] = React.useState<DetailState | null>(null)
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [notFound, setNotFound] = React.useState(false)
  const [memberOpen, setMemberOpen] = React.useState(false)
  const [milestoneOpen, setMilestoneOpen] = React.useState(false)
  const [pendingId, setPendingId] = React.useState<string | null>(null)

  const { runMutation, retryLastMutation } = useGuardedMutation<GuardContext>({
    contextId: CONTEXT_ID,
    blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation'),
  })

  const load = React.useCallback(async () => {
    setError(null)
    try {
      const list = await fetchCrudList<ProjectListItem>('delivery_projects/projects', { ids: id, pageSize: 1 })
      const project = list?.items?.[0]
      if (!project) {
        setNotFound(true)
        return
      }
      const [members, milestones] = await Promise.all([
        fetchCrudList<MemberListItem>('delivery_projects/members', { projectId: id, pageSize: 100 }),
        fetchCrudList<MilestoneListItem>('delivery_projects/milestones', { projectId: id, pageSize: 100, sortField: 'sequence', sortDir: 'asc' }),
      ])
      setState({ project, members: members?.items ?? [], milestones: milestones?.items ?? [] })
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('delivery_projects.errors.loadFailed', 'Failed to load project'))
    } finally {
      setLoading(false)
    }
  }, [id, t])

  React.useEffect(() => {
    void load()
  }, [load])

  const userIds = React.useMemo(
    () => [
      state?.project.ownerUserId ?? null,
      ...(state?.members ?? []).map((member) => member.userId),
      ...(state?.milestones ?? []).map((milestone) => milestone.completedByUserId),
    ],
    [state],
  )
  const userLabels = useUserLabels(userIds)
  const userLabel = React.useCallback((userId: string | null) => (userId ? userLabels[userId] ?? userId : '—'), [userLabels])

  const guarded = React.useCallback(async <T,>(
    key: string,
    operation: () => Promise<T>,
    payload: Record<string, unknown>,
    successMessage: string,
  ): Promise<boolean> => {
    setPendingId(key)
    try {
      await runMutation({
        operation,
        mutationPayload: payload,
        context: { formId: CONTEXT_ID, resourceKind: PROJECT_RESOURCE_KIND, resourceId: id, retryLastMutation },
      })
      flash(successMessage, 'success')
      return true
    } catch (err) {
      if (!extractOptimisticLockConflict(err)) {
        flash(err instanceof Error && err.message ? err.message : t('delivery_projects.errors.saveFailed', 'Failed to save changes'), 'error')
      }
      return false
    } finally {
      setPendingId(null)
      await load()
    }
  }, [id, load, retryLastMutation, runMutation, t])

  const changeStatus = React.useCallback(async (status: string) => {
    if (!state || status === state.project.status) return
    await guarded(
      'status',
      () => withScopedApiRequestHeaders(buildOptimisticLockHeader(state.project.updatedAt), () => updateCrud('delivery_projects/projects', { id, status })),
      { id, status },
      t('delivery_projects.flash.statusChanged', 'Project status updated'),
    )
  }, [guarded, id, state, t])

  const transitionMilestone = React.useCallback(async (milestone: MilestoneListItem, action: 'complete' | 'reopen') => {
    await guarded(
      milestone.id,
      () => withScopedApiRequestHeaders(buildOptimisticLockHeader(milestone.updatedAt), () => apiCallOrThrow(
        `/api/delivery_projects/milestones/${encodeURIComponent(milestone.id)}/${action}`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({}) },
      )),
      { id: milestone.id, action },
      action === 'complete'
        ? t('delivery_projects.flash.milestoneCompleted', 'Milestone completed')
        : t('delivery_projects.flash.milestoneReopened', 'Milestone reopened'),
    )
  }, [guarded, t])

  const deleteMilestone = React.useCallback(async (milestone: MilestoneListItem) => {
    const confirmed = await confirm({
      title: t('delivery_projects.milestones.confirmDelete', 'Delete milestone {title}?', { title: milestone.title }),
      variant: 'destructive',
    })
    if (!confirmed) return
    await guarded(
      milestone.id,
      () => withScopedApiRequestHeaders(buildOptimisticLockHeader(milestone.updatedAt), () => deleteCrud('delivery_projects/milestones', milestone.id)),
      { id: milestone.id },
      t('delivery_projects.flash.milestoneDeleted', 'Milestone deleted'),
    )
  }, [confirm, guarded, t])

  const changeRole = React.useCallback(async (member: MemberListItem, role: string) => {
    if (role === member.role) return
    await guarded(
      member.id,
      () => withScopedApiRequestHeaders(buildOptimisticLockHeader(member.updatedAt), () => updateCrud('delivery_projects/members', { id: member.id, role })),
      { id: member.id, role },
      t('delivery_projects.flash.roleChanged', 'Role updated'),
    )
  }, [guarded, t])

  const removeMember = React.useCallback(async (member: MemberListItem) => {
    const confirmed = await confirm({
      title: t('delivery_projects.team.confirmRemove', 'Remove {name} from the team?', { name: userLabel(member.userId) }),
      variant: 'destructive',
    })
    if (!confirmed) return
    await guarded(
      member.id,
      () => withScopedApiRequestHeaders(buildOptimisticLockHeader(member.updatedAt), () => deleteCrud('delivery_projects/members', member.id)),
      { id: member.id },
      t('delivery_projects.flash.memberRemoved', 'Team member removed'),
    )
  }, [confirm, guarded, t, userLabel])

  const addMember = React.useCallback(async (values: MemberFormValues) => {
    const payload = { projectId: id, userId: values.userId, role: values.role }
    const ok = await guarded('member:new', () => createCrud('delivery_projects/members', payload), payload, t('delivery_projects.flash.memberAdded', 'Team member added'))
    if (!ok) throw new Error(t('delivery_projects.errors.saveFailed', 'Failed to save changes'))
  }, [guarded, id, t])

  const addMilestone = React.useCallback(async (values: MilestoneFormValues) => {
    const payload = {
      projectId: id,
      title: values.title,
      dueDate: values.dueDate ? values.dueDate : null,
      sequence: Number(values.sequence) || 0,
    }
    const ok = await guarded('milestone:new', () => createCrud('delivery_projects/milestones', payload), payload, t('delivery_projects.flash.milestoneAdded', 'Milestone added'))
    if (!ok) throw new Error(t('delivery_projects.errors.saveFailed', 'Failed to save changes'))
  }, [guarded, id, t])

  const handleDelete = React.useCallback(async () => {
    if (!state) return
    const confirmed = await confirm({
      title: t('delivery_projects.list.confirmDelete', 'Delete project {name}?', { name: state.project.name }),
      variant: 'destructive',
    })
    if (!confirmed) return
    const ok = await guarded(
      'project:delete',
      () => withScopedApiRequestHeaders(buildOptimisticLockHeader(state.project.updatedAt), () => deleteCrud('delivery_projects/projects', id)),
      { id },
      t('delivery_projects.flash.projectDeleted', 'Project deleted'),
    )
    if (ok) router.push(LIST_HREF)
  }, [confirm, guarded, id, router, state, t])

  if (loading) return <LoadingMessage label={t('delivery_projects.detail.loading', 'Loading project…')} />
  if (notFound) {
    return (
      <RecordNotFoundState
        label={t('delivery_projects.errors.projectNotFound', 'Project not found')}
        backHref={LIST_HREF}
        backLabel={t('delivery_projects.detail.back', 'Back to projects')}
      />
    )
  }
  if (error || !state) return <ErrorMessage label={error ?? t('delivery_projects.errors.loadFailed', 'Failed to load project')} />

  const { project, members, milestones } = state
  const progress = computeMilestoneProgress(milestones.map((milestone) => milestone.status))
  const suggestDone = shouldSuggestProjectDone(project.status, progress)
  const today = todayDateOnly()
  const nextSequence = milestones.reduce((max, milestone) => Math.max(max, milestone.sequence), 0) + 1

  return (
    <div className="space-y-6" data-testid="delivery-project-detail">
      <FormHeader
        mode="detail"
        backHref={LIST_HREF}
        backLabel={t('delivery_projects.detail.back', 'Back to projects')}
        entityTypeLabel={t('delivery_projects.detail.entityLabel', 'Delivery project')}
        title={project.name}
        statusBadge={<ProjectStatusBadge status={project.status} />}
        menuActions={[
          { id: 'edit', label: t('delivery_projects.detail.actions.edit', 'Edit project'), onSelect: () => router.push(`${LIST_HREF}/${id}/edit`) },
        ]}
        onDelete={() => { void handleDelete() }}
        deleteLabel={t('delivery_projects.detail.actions.delete', 'Delete')}
      />

      {suggestDone ? (
        <Alert
          status="success"
          action={(
            <Button type="button" size="sm" variant="outline" disabled={pendingId === 'status'} onClick={() => { void changeStatus('done') }}>
              {t('delivery_projects.detail.suggestDone.action', 'Mark project done')}
            </Button>
          )}
        >
          <AlertDescription>{t('delivery_projects.detail.suggestDone.message', 'All milestones are closed. Mark the project as done?')}</AlertDescription>
        </Alert>
      ) : null}

      <Section title={t('delivery_projects.detail.sections.overview', 'Overview')}>
        <dl className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label={t('delivery_projects.detail.fields.status', 'Status')}>
            <Select value={project.status} onValueChange={(value) => { void changeStatus(value) }} disabled={pendingId === 'status'}>
              <SelectTrigger className="w-48" aria-label={t('delivery_projects.detail.fields.status', 'Status')} data-testid="project-status-select">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PROJECT_STATUSES.map((status) => (
                  <SelectItem key={status} value={status}>{t(`delivery_projects.status.${status}`, status)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label={t('delivery_projects.detail.fields.progress', 'Milestones')}>
            <ProgressSummary progress={progress} />
          </Field>
          <Field label={t('delivery_projects.detail.fields.owner', 'Owner')}>{userLabel(project.ownerUserId)}</Field>
          <Field label={t('delivery_projects.detail.fields.startDate', 'Start date')}>{project.startDate ?? '—'}</Field>
          <Field label={t('delivery_projects.detail.fields.endDate', 'End date')}>{project.endDate ?? '—'}</Field>
          <Field label={t('delivery_projects.detail.fields.deal', 'CRM deal')}>
            {project.dealId ? (
              <Link className="text-primary hover:underline" href={`/backend/customers/deals/${project.dealId}`}>
                {t('delivery_projects.detail.links.openDeal', 'Open deal')}
              </Link>
            ) : '—'}
          </Field>
          <Field label={t('delivery_projects.detail.fields.company', 'Company')}>
            {project.customerCompanyId ? (
              <Link className="text-primary hover:underline" href={`/backend/customers/companies-v2/${project.customerCompanyId}`}>
                {project.customerCompanyName ?? t('delivery_projects.detail.links.openCompany', 'Open company')}
              </Link>
            ) : '—'}
          </Field>
          <Field label={t('delivery_projects.detail.fields.person', 'Contact person')}>
            {project.customerPersonId ? (
              <Link className="text-primary hover:underline" href={`/backend/customers/people-v2/${project.customerPersonId}`}>
                {project.customerPersonName ?? t('delivery_projects.detail.links.openPerson', 'Open person')}
              </Link>
            ) : '—'}
          </Field>
        </dl>
        {project.description ? <p className="mt-4 whitespace-pre-wrap text-sm text-muted-foreground">{project.description}</p> : null}
      </Section>

      <Section
        title={t('delivery_projects.detail.sections.milestones', 'Milestones')}
        testId="delivery-project-milestones"
        actions={(
          <Button type="button" size="sm" variant="outline" onClick={() => setMilestoneOpen(true)}>
            <Plus className="size-4" aria-hidden />
            {t('delivery_projects.milestones.add', 'Add milestone')}
          </Button>
        )}
      >
        {milestones.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('delivery_projects.milestones.empty', 'No milestones yet.')}</p>
        ) : (
          <ul className="divide-y divide-border" aria-label={t('delivery_projects.milestones.listLabel', 'Milestone checklist')}>
            {milestones.map((milestone) => {
              const done = milestone.status === 'done'
              const busy = pendingId === milestone.id
              return (
                <li key={milestone.id} className="flex flex-wrap items-center justify-between gap-3 py-3" data-testid={`milestone-row-${milestone.sequence}`}>
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={done ? 'text-sm font-medium text-muted-foreground line-through' : 'text-sm font-medium'}>{milestone.title}</span>
                      <MilestoneStatusBadge status={milestone.status} overdue={isMilestoneOverdue(milestone.dueDate, milestone.status, today)} />
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {t('delivery_projects.milestones.due', 'Due {date}', { date: milestone.dueDate ?? '—' })}
                      {done && milestone.completedAt
                        ? ` · ${t('delivery_projects.milestones.completedBy', 'Completed {date} by {user}', {
                            date: new Date(milestone.completedAt).toLocaleDateString(),
                            user: userLabel(milestone.completedByUserId),
                          })}`
                        : null}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    {done ? (
                      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => { void transitionMilestone(milestone, 'reopen') }}>
                        <RotateCcw className="size-4" aria-hidden />
                        {t('delivery_projects.milestones.reopen', 'Reopen')}
                      </Button>
                    ) : (
                      <Button type="button" size="sm" disabled={busy} onClick={() => { void transitionMilestone(milestone, 'complete') }}>
                        <Check className="size-4" aria-hidden />
                        {t('delivery_projects.milestones.complete', 'Complete')}
                      </Button>
                    )}
                    <IconButton
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={busy}
                      aria-label={t('delivery_projects.milestones.delete', 'Delete milestone')}
                      onClick={() => { void deleteMilestone(milestone) }}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      <Section
        title={t('delivery_projects.detail.sections.team', 'Team')}
        testId="delivery-project-team"
        actions={(
          <Button type="button" size="sm" variant="outline" onClick={() => setMemberOpen(true)}>
            <Plus className="size-4" aria-hidden />
            {t('delivery_projects.team.add', 'Add member')}
          </Button>
        )}
      >
        {members.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('delivery_projects.team.empty', 'No team members yet.')}</p>
        ) : (
          <ul className="divide-y divide-border" aria-label={t('delivery_projects.team.listLabel', 'Project team')}>
            {members.map((member) => (
              <li key={member.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <span className="min-w-0 truncate text-sm">{userLabel(member.userId)}</span>
                <div className="flex items-center gap-2">
                  <Select value={member.role} onValueChange={(value) => { void changeRole(member, value) }} disabled={pendingId === member.id}>
                    <SelectTrigger className="w-36" aria-label={t('delivery_projects.team.fields.role', 'Role')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {MEMBER_ROLES.map((role) => (
                        <SelectItem key={role} value={role}>{t(`delivery_projects.role.${role}`, role)}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <IconButton
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={pendingId === member.id}
                    aria-label={t('delivery_projects.team.remove', 'Remove member')}
                    onClick={() => { void removeMember(member) }}
                  >
                    <Trash2 className="size-4" aria-hidden />
                  </IconButton>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <MemberDialog open={memberOpen} onClose={() => setMemberOpen(false)} onSubmit={addMember} />
      <MilestoneDialog open={milestoneOpen} nextSequence={nextSequence} onClose={() => setMilestoneOpen(false)} onSubmit={addMilestone} />
      {ConfirmDialogElement}
    </div>
  )
}

export default ProjectDetail
