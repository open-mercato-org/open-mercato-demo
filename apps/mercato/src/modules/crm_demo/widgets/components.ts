import type * as React from 'react'
import type { ComponentOverride } from '@open-mercato/shared/modules/widgets/component-registry'
import type { DealCardProps } from '@open-mercato/core/modules/customers/backend/customers/deals/pipeline/components/DealCard'
import type { ViewTabsRowProps } from '@open-mercato/core/modules/customers/backend/customers/deals/pipeline/components/ViewTabsRow'
import { withCrmDealCard } from '../components/CrmDealCard'
import { withCrmViewTabs } from '../components/CrmViewTabs'

export const componentOverrides: ComponentOverride[] = [
  {
    target: { componentId: 'section:customers.deals.pipelineCard' },
    priority: 60,
    metadata: { module: 'crm_demo' },
    wrapper: (Original) => withCrmDealCard(
      Original as React.ComponentType<DealCardProps>,
    ) as React.ComponentType<unknown>,
  },
  {
    target: { componentId: 'section:customers.deals.viewTabs' },
    priority: 60,
    metadata: { module: 'crm_demo' },
    wrapper: (Original) => withCrmViewTabs(
      Original as React.ComponentType<ViewTabsRowProps>,
    ) as React.ComponentType<unknown>,
  },
]

export default componentOverrides
