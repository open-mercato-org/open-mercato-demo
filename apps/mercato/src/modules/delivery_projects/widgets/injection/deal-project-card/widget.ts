import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import DealProjectCardWidget from './widget.client'

type DealContext = {
  resourceKind?: string
  resourceId?: string
}

const widget: InjectionWidgetModule<DealContext, unknown> = {
  metadata: {
    id: 'delivery_projects.injection.deal-project-card',
    title: 'Delivery project',
    description: 'Shows the delivery project created from this deal with milestone progress.',
    features: ['delivery_projects.view'],
    requiredModules: ['customers'],
    priority: 40,
    enabled: true,
  },
  Widget: DealProjectCardWidget,
}

export default widget
