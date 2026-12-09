"use client"

import * as React from 'react'
import Link from 'next/link'
import { ExternalLink, Inbox, Lock, Sparkles, ThumbsUp, Trash2 } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { Tag } from '@open-mercato/ui/primitives/tag'
import { SimpleTooltip } from '@open-mercato/ui/primitives/tooltip'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { surfaceRecordConflict } from '@open-mercato/ui/backend/conflicts'
import type { CockpitDraft } from '../../lib/cockpitModel'
import { useBizdevMutation } from '../useBizdevMutation'
import { postDraftAction, type DraftAction } from './cockpitApi'

function readErrorMessage(err: unknown, fallback: string): string {
  if (err && typeof err === 'object' && 'message' in err) {
    const message = (err as { message?: unknown }).message
    if (typeof message === 'string' && message.trim()) return message
  }
  return fallback
}

type DraftItemProps = {
  draft: CockpitDraft
  busy: boolean
  onAction: (draft: CockpitDraft, action: DraftAction) => void
}

function DraftItem({ draft, busy, onAction }: DraftItemProps) {
  const t = useT()
  const approveButton = (
    <Button
      type="button"
      size="sm"
      onClick={() => onAction(draft, 'approve')}
      disabled={busy || !draft.viewerMayApprove}
      data-testid="bizdev-cockpit-draft-approve"
    >
      <ThumbsUp aria-hidden="true" />
      {t('bizdev_agents.cockpit.approvals.approve', 'Approve')}
    </Button>
  )
  return (
    <li
      className="space-y-2 rounded-lg border border-status-warning-border bg-card p-3 shadow-xs animate-in fade-in slide-in-from-right-2 duration-500"
      data-testid="bizdev-cockpit-draft"
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-foreground">
            {draft.personName ?? t('bizdev_agents.cockpit.card.unknownPerson', 'Unknown person')}
          </p>
          <p className="truncate text-xs text-muted-foreground">{draft.companyName ?? ''}</p>
        </div>
        <Tag variant="info">{t(`bizdev_agents.cockpit.channel.${draft.channel}`, draft.channel)}</Tag>
      </div>
      {draft.hookTitle ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <Sparkles className="size-3.5 shrink-0 text-status-warning-icon" aria-hidden="true" />
          <span className="truncate">{t('bizdev_agents.cockpit.approvals.hook', 'Hook: {hook}', { hook: draft.hookTitle })}</span>
        </p>
      ) : null}
      <div className="rounded-md bg-muted px-3 py-2 text-sm text-foreground">
        {draft.subject ? <p className="mb-1 font-medium">{draft.subject}</p> : null}
        <p className="line-clamp-5 whitespace-pre-line">{draft.body}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {draft.viewerMayApprove ? (
          approveButton
        ) : (
          <SimpleTooltip
            content={t('bizdev_agents.cockpit.approvals.ownerOnly', 'Only the owner ({owner}) or their operator can approve this draft', {
              owner: draft.ownerName ?? t('bizdev_agents.cockpit.approvals.unassigned', 'unassigned'),
            })}
          >
            <span tabIndex={0} className="inline-flex">
              {approveButton}
            </span>
          </SimpleTooltip>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => onAction(draft, 'discard')}
          disabled={busy}
          data-testid="bizdev-cockpit-draft-discard"
        >
          <Trash2 aria-hidden="true" />
          {t('bizdev_agents.cockpit.approvals.discard', 'Discard')}
        </Button>
        <Button asChild size="sm" variant="muted" className="ml-auto">
          <Link href={`/backend/outreach/prospects/${encodeURIComponent(draft.prospectId)}`}>
            <ExternalLink aria-hidden="true" />
            {t('bizdev_agents.cockpit.approvals.edit', 'Edit')}
          </Link>
        </Button>
      </div>
      {!draft.viewerMayApprove ? (
        <p className="flex items-center gap-1.5 text-xs text-status-warning-text" data-testid="bizdev-cockpit-draft-owner-only">
          <Lock className="size-3.5 shrink-0" aria-hidden="true" />
          {t('bizdev_agents.cockpit.approvals.ownerOnlyInline', '{owner} approves this one — or take over the prospect', {
            owner: draft.ownerName ?? t('bizdev_agents.cockpit.approvals.unassigned', 'unassigned'),
          })}
        </p>
      ) : null}
    </li>
  )
}

export function ApprovalsRail({ drafts, onChanged, onDropped }: { drafts: CockpitDraft[]; onChanged: () => void; onDropped: (draftId: string) => void }) {
  const t = useT()
  const mutate = useBizdevMutation('bizdev-cockpit-approvals')
  const [busyId, setBusyId] = React.useState<string | null>(null)

  const handleAction = React.useCallback(
    async (draft: CockpitDraft, action: DraftAction) => {
      setBusyId(draft.id)
      try {
        await mutate({
          resourceId: draft.id,
          payload: { draftId: draft.id, action },
          operation: () => postDraftAction(draft.id, action, draft.updatedAt),
        })
        onDropped(draft.id)
        flash(
          action === 'approve'
            ? t('bizdev_agents.cockpit.approvals.approved', 'Approved — copy it from the outreach workspace and send it yourself')
            : t('bizdev_agents.cockpit.approvals.discarded', 'Draft discarded'),
          'success',
        )
      } catch (err) {
        if (!surfaceRecordConflict(err, t, { onRefresh: onChanged })) {
          flash(readErrorMessage(err, t('bizdev_agents.cockpit.approvals.failed', 'Could not update the draft')), 'error')
        }
      } finally {
        setBusyId(null)
        onChanged()
      }
    },
    [mutate, onChanged, onDropped, t],
  )

  return (
    <section className="flex flex-col rounded-xl border border-border bg-card" data-testid="bizdev-cockpit-approvals">
      <header className="flex items-center gap-2 border-b border-border px-4 py-3">
        <ThumbsUp className="size-4 text-status-warning-icon" aria-hidden="true" />
        <h2 className="flex-1 text-sm font-semibold text-foreground">{t('bizdev_agents.cockpit.approvals.title', 'Awaiting your approval')}</h2>
        <span className="rounded-full bg-status-warning-bg px-2 py-0.5 text-xs font-semibold text-status-warning-text">{drafts.length}</span>
      </header>
      <div className="max-h-128 overflow-y-auto p-3">
        {drafts.length === 0 ? (
          <EmptyState
            size="sm"
            variant="subtle"
            icon={<Inbox className="size-5" aria-hidden="true" />}
            title={t('bizdev_agents.cockpit.approvals.emptyTitle', 'Inbox zero')}
            description={t('bizdev_agents.cockpit.approvals.emptyDescription', 'New AI drafts show up here the moment the drafter finishes. You approve — nothing is ever sent automatically.')}
          />
        ) : (
          <ul className="space-y-3">
            {drafts.map((draft) => (
              <DraftItem key={draft.id} draft={draft} busy={busyId !== null} onAction={(item, action) => void handleAction(item, action)} />
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}
