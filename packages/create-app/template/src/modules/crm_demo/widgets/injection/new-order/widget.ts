import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import NewOrderWidget from './widget.client'

const widget: InjectionWidgetModule<Record<string, unknown>, Record<string, unknown>> = {
  metadata: {
    id: 'crm_demo.injection.new-order',
    title: 'CRM demo – New order',
    description: 'Primary "New order" button that simulates another incoming quote request e-mail.',
    features: ['crm_demo.manage'],
    priority: 100,
    enabled: true,
  },
  Widget: NewOrderWidget,
}

export default widget
