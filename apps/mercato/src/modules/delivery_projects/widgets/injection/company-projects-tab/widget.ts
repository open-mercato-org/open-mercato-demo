import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import CompanyProjectsTabWidget from './widget.client'

type CompanyContext = {
  resourceKind?: string
  resourceId?: string
}

const widget: InjectionWidgetModule<CompanyContext, unknown> = {
  metadata: {
    id: 'delivery_projects.injection.company-projects-tab',
    title: 'Projects',
    description: 'Delivery projects linked to the current CRM company.',
    features: ['delivery_projects.view'],
    requiredModules: ['customers'],
    priority: 30,
    enabled: true,
  },
  Widget: CompanyProjectsTabWidget,
}

export default widget
