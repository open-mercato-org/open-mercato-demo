"use client"

import * as React from 'react'
import Link from 'next/link'
import { Flame } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { cn } from '@open-mercato/shared/lib/utils'
import { hasAllFeatures } from '@open-mercato/shared/security/features'
import { useBackendChrome } from '@open-mercato/ui/backend/BackendChromeProvider'
import type { ViewTabsRowProps } from '@open-mercato/core/modules/customers/backend/customers/deals/pipeline/components/ViewTabsRow'
import { getDemoState, refreshDemoState, useDemoState } from './demoStore'
import { NewOrderButton } from './NewOrderButton'

export const CRM_DEMO_PRIORITY_HREF = '/backend/crm-demo/priority'

export function withCrmViewTabs(Original: React.ComponentType<ViewTabsRowProps>): React.ComponentType<ViewTabsRowProps> {
  function CrmDemoViewTabsRow(props: ViewTabsRowProps) {
    const t = useT()
    const state = useDemoState()
    const { payload } = useBackendChrome()
    const canView = hasAllFeatures(payload?.grantedFeatures, ['crm_demo.view'])
    const canManage = hasAllFeatures(payload?.grantedFeatures, ['crm_demo.manage'])

    React.useEffect(() => {
      if (canView && !getDemoState()) void refreshDemoState()
    }, [canView])

    if (!canView || !state) return <Original {...props} />

    const showPriority = state.priorityView
    const showNewOrder = canManage && props.active === 'kanban'
    if (!showPriority && !showNewOrder) return <Original {...props} />

    return (
      <div className={cn('flex items-end', props.className)}>
        <Original {...props} className="shrink-0" />
        {showPriority ? (
          <div className="flex items-end border-b border-border">
            <Link
              href={CRM_DEMO_PRIORITY_HREF}
              role="tab"
              aria-selected={false}
              className="inline-flex items-center gap-1.5 border-b-2 border-transparent px-3.5 py-2.5 text-sm leading-normal text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:shadow-focus"
            >
              <Flame className="size-3.5" aria-hidden="true" />
              {t('crm_demo.priority.tab', 'Top priority')}
            </Link>
          </div>
        ) : null}
        <div className="flex flex-1 items-end justify-end self-stretch border-b border-border pb-1.5">
          {showNewOrder ? <NewOrderButton /> : null}
        </div>
      </div>
    )
  }
  CrmDemoViewTabsRow.displayName = 'CrmDemoViewTabsRow'
  return CrmDemoViewTabsRow
}
