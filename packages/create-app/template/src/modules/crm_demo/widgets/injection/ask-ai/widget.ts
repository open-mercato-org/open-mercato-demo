import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import CrmDemoAskAiWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'crm_demo.injection.ask-ai',
    title: 'Smart CRM Ask AI panel',
    description: 'Right-side Ask AI panel with exactly three demo operations: add a workflow draft, Top priority, and a pricing rule change.',
    features: ['crm_demo.view'],
  },
  Widget: CrmDemoAskAiWidget,
}

export default widget
