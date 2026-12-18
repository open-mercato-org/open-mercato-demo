import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import CrmDemoDeckWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'crm_demo.injection.deck',
    title: 'Smart CRM demo deck',
    description: 'Fixed footer with the demo state, the latest order timeline, counters and presenter controls; drives the processing clock.',
    features: ['crm_demo.view'],
  },
  Widget: CrmDemoDeckWidget,
}

export default widget
