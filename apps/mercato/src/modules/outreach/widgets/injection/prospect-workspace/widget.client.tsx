"use client"

import * as React from 'react'
import Link from 'next/link'
import { ExternalLink } from 'lucide-react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { OutreachWorkspace } from '../../../components/OutreachWorkspace'
import { readWorkspaceContext } from '../../../lib/workspaceView'

export default function ProspectWorkspaceWidget({ context }: InjectionWidgetComponentProps<unknown, unknown>) {
  const t = useT()
  const workspace = readWorkspaceContext(context)
  const onChangedRef = React.useRef(workspace?.onChanged ?? null)
  React.useEffect(() => {
    onChangedRef.current = workspace?.onChanged ?? null
  })
  const handleChanged = React.useCallback(() => onChangedRef.current?.(), [])
  if (!workspace) return null
  return (
    <div className="space-y-2 border-t border-border pt-4" data-testid="outreach-inline-workspace">
      <OutreachWorkspace key={workspace.prospectId} prospectId={workspace.prospectId} variant="embedded" onChanged={handleChanged} />
      {workspace.surface === 'company-detail' ? (
        <div className="flex justify-end">
          <Link
            href={`/backend/outreach/prospects/${encodeURIComponent(workspace.prospectId)}`}
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground hover:underline"
          >
            <ExternalLink className="size-3" aria-hidden />
            {t('outreach.inline.openFull', 'Open full outreach page')}
          </Link>
        </div>
      ) : null}
    </div>
  )
}
