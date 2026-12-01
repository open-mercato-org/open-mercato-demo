"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { Textarea } from '@open-mercato/ui/primitives/textarea'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@open-mercato/ui/primitives/dialog'
import type { StrategyVersionListItem } from '../api/strategy-versions/route'
import { LIMITS } from '../data/validators'
import { diffVersionContent } from '../lib/versionContent'
import { formatContentField, toContentSource } from './versionDisplay'

export type PublishVersionDialogProps = {
  open: boolean
  draft: StrategyVersionListItem
  published: StrategyVersionListItem | null
  submitting: boolean
  onCancel: () => void
  onConfirm: (changelog: string | null) => void
}

export function PublishVersionDialog({ open, draft, published, submitting, onCancel, onConfirm }: PublishVersionDialogProps) {
  const t = useT()
  const [changelog, setChangelog] = React.useState(draft.changelog ?? '')
  React.useEffect(() => {
    if (open) setChangelog(draft.changelog ?? '')
  }, [draft.changelog, open])

  const draftSource = React.useMemo(() => toContentSource(draft), [draft])
  const publishedSource = React.useMemo(() => (published ? toContentSource(published) : null), [published])
  const changedFields = React.useMemo(() => diffVersionContent(publishedSource, draftSource), [draftSource, publishedSource])
  const tooLong = changelog.length > LIMITS.changelog
  const canSubmit = !submitting && !tooLong && changedFields.length > 0

  const submit = () => {
    if (!canSubmit) return
    const trimmed = changelog.trim()
    onConfirm(trimmed.length ? trimmed : null)
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onCancel() : undefined)}>
      <DialogContent
        size="lg"
        data-testid="bizdev-publish-dialog"
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault()
            submit()
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {t('bizdev_playbooks.publish.title', 'Publish v{number}', { number: draft.versionNumber })}
          </DialogTitle>
          <DialogDescription>
            {published
              ? t('bizdev_playbooks.publish.description', 'v{previous} will be superseded and affected prospects re-scored.', {
                  previous: published.versionNumber,
                })
              : t('bizdev_playbooks.publish.descriptionFirst', 'This becomes the first published version of the strategy.')}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {changedFields.length === 0 ? (
            <p className="text-sm text-status-warning-text" data-testid="bizdev-publish-no-changes">
              {t('bizdev_playbooks.errors.noChanges', 'This draft is identical to the published version.')}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" data-testid="bizdev-publish-diff">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground">
                    <th className="py-2 pr-4 font-medium">{t('bizdev_playbooks.publish.columns.field', 'Field')}</th>
                    <th className="py-2 pr-4 font-medium">
                      {published
                        ? t('bizdev_playbooks.version.label', 'v{number}', { number: published.versionNumber })
                        : t('bizdev_playbooks.publish.columns.before', 'Before')}
                    </th>
                    <th className="py-2 font-medium">
                      {t('bizdev_playbooks.version.label', 'v{number}', { number: draft.versionNumber })}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {changedFields.map((field) => (
                    <tr key={field} className="border-b border-border align-top" data-testid={`bizdev-publish-diff-${field}`}>
                      <td className="py-2 pr-4 font-medium">{t(`bizdev_playbooks.version.fields.${field}`, field)}</td>
                      <td className="py-2 pr-4 text-muted-foreground">{formatContentField(field, publishedSource, t)}</td>
                      <td className="py-2">{formatContentField(field, draftSource, t)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <label className="block space-y-1 text-sm">
            <span className="font-medium">{t('bizdev_playbooks.version.fields.changelog', 'Changelog')}</span>
            <Textarea
              value={changelog}
              rows={3}
              maxLength={LIMITS.changelog}
              onChange={(event) => setChangelog(event.target.value)}
              placeholder={t('bizdev_playbooks.publish.changelogPlaceholder', 'What changed and why')}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            {t('bizdev_playbooks.publish.savedOnly', 'Only the saved draft is published. Save pending edits first.')}
          </p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
            {t('bizdev_playbooks.actions.cancel', 'Cancel')}
          </Button>
          <Button type="button" onClick={submit} disabled={!canSubmit} data-testid="bizdev-publish-confirm">
            {submitting ? t('bizdev_playbooks.publish.publishing', 'Publishing…') : t('bizdev_playbooks.publish.confirm', 'Publish')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
