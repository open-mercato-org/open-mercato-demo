"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import type { StrategyVersionListItem } from '../api/strategy-versions/route'
import { VERSION_CONTENT_FIELDS } from '../lib/versionContent'
import { formatContentField, toContentSource } from './versionDisplay'

export function VersionReadOnly({ version }: { version: StrategyVersionListItem }) {
  const t = useT()
  const source = toContentSource(version)
  return (
    <div className="space-y-4" data-testid="bizdev-version-readonly">
      <p className="text-sm text-muted-foreground">
        {t('bizdev_playbooks.version.readOnlyHint', 'Published versions are immutable. Create a new draft to change targeting.')}
      </p>
      <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-[14rem_1fr]">
        {VERSION_CONTENT_FIELDS.map((field) => (
          <React.Fragment key={field}>
            <dt className="text-sm font-medium text-muted-foreground">{t(`bizdev_playbooks.version.fields.${field}`, field)}</dt>
            <dd className="text-sm" data-testid={`bizdev-version-field-${field}`}>{formatContentField(field, source, t)}</dd>
          </React.Fragment>
        ))}
        {version.changelog ? (
          <>
            <dt className="text-sm font-medium text-muted-foreground">{t('bizdev_playbooks.version.fields.changelog', 'Changelog')}</dt>
            <dd className="text-sm">{version.changelog}</dd>
          </>
        ) : null}
        {version.publishedAt ? (
          <>
            <dt className="text-sm font-medium text-muted-foreground">{t('bizdev_playbooks.version.fields.publishedAt', 'Published')}</dt>
            <dd className="text-sm">{new Date(version.publishedAt).toLocaleString()}</dd>
          </>
        ) : null}
      </dl>
    </div>
  )
}
