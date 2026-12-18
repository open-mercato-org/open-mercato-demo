import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import CrmDemoDialogsWidget from './widget.client'

const widget: InjectionWidgetModule<Record<string, unknown>, Record<string, unknown>> = {
  metadata: {
    id: 'crm_demo.injection.dialogs',
    title: 'CRM demo – dialogs',
    description: 'Customer request, e-mail draft review, sent e-mail and customer reply dialogs opened from the demo deal cards.',
    features: ['crm_demo.view'],
    priority: 70,
    enabled: true,
  },
  Widget: CrmDemoDialogsWidget,
}

export default widget
