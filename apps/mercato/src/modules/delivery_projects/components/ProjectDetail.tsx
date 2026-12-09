"use client"

import * as React from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Building2, CalendarClock, Check, Flag, Handshake, Plus, RotateCcw, SkipForward, Trash2, UserRound } from 'lucide-react'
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
import { Avatar } from '@open-mercato/ui/primitives/avatar'
import { CircularProgress } from '@open-mercato/ui/primitives/progress'
import { MEMBER_ROLES, PROJECT_RESOURCE_KIND, PROJECT_STATUSES } from '../data/constants'
import { computeMilestoneProgress, shouldSuggestProjectDone } from '../lib/milestones'
import { MilestoneStatusBadge, ProjectStatusBadge, isMilestoneOverdue, todayDateOnly } from './badges'
import { MemberDialog, type MemberFormValues } from './MemberDialog'
import { MilestoneDialog, type MilestoneFormValues } from './MilestoneDialog'
import { useUserLabels } from './userLookup'
import { useDateFormatters } from './dateFormat'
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

function Section({ title, actions, children, testId, className }: { title: string; actions?: React.ReactNode; children: React.ReactNode; testId?: string; className?: string }) {
  return (
    <section className={`rounded-xl border border-border bg-card p-5 ${className ?? ''}`} data-testid={testId}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  )
}

function DetailRow({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
        <span aria-hidden="true">{icon}</span>
        {label}
      </dt>
      <dd className="min-w-0 truncate text-right text-sm font-medium">{children}</dd>
    </div>
  )
}

function HeroStat({ label, value, tone }: { label: string; value: string; tone?: 'error' }) {
  return (
    <div className="space-y-1 px-4 first:pl-0 last:pr-0">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={tone === 'error' ? 'text-sm font-semibold text-status-error-text' : 'text-sm font-semibold'}>{value}</p>
    </div>
  )
}

function MilestoneMarker({ state, sequence }: { state: 'done' | 'skipped' | 'overdue' | 'next' | 'open'; sequence: number }) {
  if (state === 'done') {
    return (
      <span className="flex size-8 items-center justify-center rounded-full bg-status-success-bg text-status-success-icon ring-1 ring-status-success-border">
        <Check className="size-4" aria-hidden />
      </span>
    )
  }
  if (state === 'skipped') {
    return (
      <span className="flex size-8 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <SkipForward className="size-4" aria-hidden />
      </span>
    )
  }
  const tone =
    state === 'overdue'
      ? 'bg-status-error-bg text-status-error-icon ring-1 ring-status-error-border'
      : state === 'next'
        ? 'bg-primary text-primary-foreground ring-4 ring-primary/15'
        : 'border border-border bg-background text-muted-foreground'
  return <span className={`flex size-8 items-center justify-center rounded-full text-xs font-semibold ${tone}`}>{sequence}</span>
}

export function ProjectDetail({ id }: { id: string }) {
  const t = useT()
  const { formatDate, formatRelative } = useDateFormatters()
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
  const closed = progress.done + progress.skipped
  const nextMilestone = milestones.find((milestone) => milestone.status === 'open') ?? null
  const overdueCount = milestones.filter((milestone) => isMilestoneOverdue(milestone.dueDate, milestone.status, today)).length
  const notSet = t('delivery_projects.detail.hero.notSet', 'Not set')
  const nextDue = nextMilestone ? formatDate(nextMilestone.dueDate) : null
  const nextRelative = nextMilestone ? formatRelative(nextMilestone.dueDate, today) : null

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

      <section className="flex flex-col gap-5 rounded-xl border border-border bg-card p-5 lg:flex-row lg:items-center" data-testid="delivery-project-hero">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <CircularProgress
            value={closed}
            max={Math.max(progress.total, 1)}
            size={72}
            tone={progress.allClosed ? 'success' : 'accent'}
            showValue
            ariaLabel={t('delivery_projects.progress.aria', '{closed} of {total} milestones closed', { closed, total: progress.total })}
          />
          <div className="min-w-0 space-y-1">
            <p className="text-lg font-semibold leading-tight">
              {progress.total === 0
                ? t('delivery_projects.detail.hero.noMilestones', 'No milestones yet')
                : t('delivery_projects.progress.aria', '{closed} of {total} milestones closed', { closed, total: progress.total })}
            </p>
            {nextMilestone ? (
              <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
                <Flag className="size-3.5" aria-hidden />
                <span>{t('delivery_projects.detail.hero.next', 'Next up')}:</span>
                <span className="font-medium text-foreground">{nextMilestone.title}</span>
                {nextDue ? <span>· {nextDue}{nextRelative ? ` (${nextRelative})` : ''}</span> : null}
              </p>
            ) : progress.total > 0 ? (
              <p className="text-sm text-muted-foreground">{t('delivery_projects.detail.hero.allClosed', 'Every milestone is closed.')}</p>
            ) : (
              <p className="text-sm text-muted-foreground">{t('delivery_projects.detail.hero.addFirst', 'Add the first milestone to start tracking delivery.')}</p>
            )}
          </div>
        </div>
        <div className="flex divide-x divide-border border-t border-border pt-4 lg:border-t-0 lg:pt-0">
          <HeroStat label={t('delivery_projects.detail.fields.startDate', 'Start date')} value={formatDate(project.startDate) ?? notSet} />
          <HeroStat label={t('delivery_projects.detail.hero.targetEnd', 'Target end')} value={formatDate(project.endDate) ?? notSet} />
          <HeroStat
            label={t('delivery_projects.detail.hero.overdue', 'Overdue')}
            value={String(overdueCount)}
            tone={overdueCount > 0 ? 'error' : undefined}
          />
        </div>
      </section>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <Section
          className="lg:col-span-2"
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
            <ol aria-label={t('delivery_projects.milestones.listLabel', 'Milestone checklist')}>
              {milestones.map((milestone, index) => {
                const done = milestone.status === 'done'
                const skipped = milestone.status === 'skipped'
                const overdue = isMilestoneOverdue(milestone.dueDate, milestone.status, today)
                const isNext = nextMilestone?.id === milestone.id
                const busy = pendingId === milestone.id
                const markerState = done ? 'done' : skipped ? 'skipped' : overdue ? 'overdue' : isNext ? 'next' : 'open'
                const dueLabel = formatDate(milestone.dueDate)
                const relative = !done && !skipped ? formatRelative(milestone.dueDate, today) : null
                const last = index === milestones.length - 1
                return (
                  <li key={milestone.id} className="group/row relative flex gap-3" data-testid={`milestone-row-${milestone.sequence}`}>
                    <div className="relative flex flex-col items-center">
                      <MilestoneMarker state={markerState} sequence={index + 1} />
                      {last ? null : <span className={done || skipped ? 'w-px flex-1 bg-status-success-border' : 'w-px flex-1 bg-border'} aria-hidden />}
                    </div>
                    <div className={`mb-3 flex min-w-0 flex-1 flex-wrap items-center justify-between gap-3 rounded-lg px-3 py-2 ${isNext ? 'bg-muted/60' : ''}`}>
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={done || skipped ? 'text-sm font-medium text-muted-foreground line-through' : 'text-sm font-medium'}>{milestone.title}</span>
                          {done || skipped || overdue ? <MilestoneStatusBadge status={milestone.status} overdue={overdue} /> : null}
                        </div>
                        <p className="text-xs text-muted-foreground">
                          {done && milestone.completedAt
                            ? t('delivery_projects.milestones.completedBy', 'Completed {date} by {user}', {
                                date: new Date(milestone.completedAt).toLocaleDateString(),
                                user: userLabel(milestone.completedByUserId),
                              })
                            : dueLabel
                              ? `${t('delivery_projects.milestones.due', 'Due {date}', { date: dueLabel })}${relative ? ` · ${relative}` : ''}`
                              : t('delivery_projects.milestones.noDue', 'No due date')}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        {done || skipped ? (
                          <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => { void transitionMilestone(milestone, 'reopen') }}>
                            <RotateCcw className="size-4" aria-hidden />
                            {t('delivery_projects.milestones.reopen', 'Reopen')}
                          </Button>
                        ) : (
                          <Button type="button" size="sm" variant={isNext ? 'default' : 'outline'} disabled={busy} onClick={() => { void transitionMilestone(milestone, 'complete') }}>
                            <Check className="size-4" aria-hidden />
                            {t('delivery_projects.milestones.complete', 'Complete')}
                          </Button>
                        )}
                        <IconButton
                          type="button"
                          variant="ghost"
                          size="sm"
                          disabled={busy}
                          className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover/row:opacity-100"
                          aria-label={t('delivery_projects.milestones.delete', 'Delete milestone')}
                          onClick={() => { void deleteMilestone(milestone) }}
                        >
                          <Trash2 className="size-4" aria-hidden />
                        </IconButton>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ol>
          )}
        </Section>

        <div className="space-y-6">
          <Section title={t('delivery_projects.detail.sections.details', 'Details')}>
            <dl className="divide-y divide-border">
              <DetailRow icon={<CalendarClock className="size-4" />} label={t('delivery_projects.detail.fields.status', 'Status')}>
                <Select value={project.status} onValueChange={(value) => { void changeStatus(value) }} disabled={pendingId === 'status'}>
                  <SelectTrigger className="ml-auto w-36" aria-label={t('delivery_projects.detail.fields.status', 'Status')} data-testid="project-status-select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROJECT_STATUSES.map((status) => (
                      <SelectItem key={status} value={status}>{t(`delivery_projects.status.${status}`, status)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </DetailRow>
              <DetailRow icon={<UserRound className="size-4" />} label={t('delivery_projects.detail.fields.owner', 'Owner')}>
                {project.ownerUserId ? (
                  <span className="inline-flex max-w-full items-center gap-2">
                    <Avatar label={userLabel(project.ownerUserId)} size="xs" />
                    <span className="truncate">{userLabel(project.ownerUserId)}</span>
                  </span>
                ) : '—'}
              </DetailRow>
              <DetailRow icon={<Building2 className="size-4" />} label={t('delivery_projects.detail.fields.company', 'Company')}>
                {project.customerCompanyId ? (
                  <Link className="text-primary hover:underline" href={`/backend/customers/companies-v2/${project.customerCompanyId}`}>
                    {project.customerCompanyName ?? t('delivery_projects.detail.links.openCompany', 'Open company')}
                  </Link>
                ) : '—'}
              </DetailRow>
              <DetailRow icon={<UserRound className="size-4" />} label={t('delivery_projects.detail.fields.person', 'Contact person')}>
                {project.customerPersonId ? (
                  <Link className="text-primary hover:underline" href={`/backend/customers/people-v2/${project.customerPersonId}`}>
                    {project.customerPersonName ?? t('delivery_projects.detail.links.openPerson', 'Open person')}
                  </Link>
                ) : '—'}
              </DetailRow>
              <DetailRow icon={<Handshake className="size-4" />} label={t('delivery_projects.detail.fields.deal', 'CRM deal')}>
                {project.dealId ? (
                  <Link className="text-primary hover:underline" href={`/backend/customers/deals/${project.dealId}`}>
                    {t('delivery_projects.detail.links.openDeal', 'Open deal')}
                  </Link>
                ) : '—'}
              </DetailRow>
            </dl>
            {project.description ? <p className="mt-3 whitespace-pre-wrap border-t border-border pt-3 text-sm text-muted-foreground">{project.description}</p> : null}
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
              <ul className="space-y-2" aria-label={t('delivery_projects.team.listLabel', 'Project team')}>
                {members.map((member) => (
                  <li key={member.id} className="group/member flex items-center gap-3">
                    <Avatar label={userLabel(member.userId)} size="sm" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{userLabel(member.userId)}</span>
                    <Select value={member.role} onValueChange={(value) => { void changeRole(member, value) }} disabled={pendingId === member.id}>
                      <SelectTrigger className="w-28" aria-label={t('delivery_projects.team.fields.role', 'Role')}>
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
                      className="opacity-0 transition-opacity focus-visible:opacity-100 group-hover/member:opacity-100"
                      aria-label={t('delivery_projects.team.remove', 'Remove member')}
                      onClick={() => { void removeMember(member) }}
                    >
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                  </li>
                ))}
              </ul>
            )}
          </Section>
        </div>
      </div>

      <MemberDialog open={memberOpen} onClose={() => setMemberOpen(false)} onSubmit={addMember} />
      <MilestoneDialog open={milestoneOpen} nextSequence={nextSequence} onClose={() => setMilestoneOpen(false)} onSubmit={addMilestone} />
      {ConfirmDialogElement}
    </div>
  )
}

export default ProjectDetail
