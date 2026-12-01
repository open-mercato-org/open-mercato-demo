import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import PersonOutreachTab from './widget.client'

type PersonContext = {
  resourceKind?: string
  resourceId?: string
  personId?: string
}

const widget: InjectionWidgetModule<PersonContext, unknown> = {
  metadata: {
    id: 'outreach.injection.person-outreach-tab',
    title: 'Outreach',
    description: 'Outreach drafts, approval and the touch timeline for the CRM person.',
    features: ['outreach.view', 'prospects.view'],
    requiredModules: ['customers', 'prospects'],
    priority: 40,
    enabled: true,
  },
  Widget: PersonOutreachTab,
}

export default widget
