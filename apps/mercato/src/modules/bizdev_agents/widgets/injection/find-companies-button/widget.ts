import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import FindCompaniesButtonWidget from './widget.client'

const widget: InjectionWidgetModule<unknown, unknown> = {
  metadata: {
    id: 'bizdev_agents.injection.find-companies-button',
    title: 'Find companies',
    description: 'Starts the company scout on the live web for the strategy.',
    features: ['bizdev_agents.run'],
    requiredModules: ['bizdev_playbooks'],
    priority: 50,
    enabled: true,
  },
  Widget: FindCompaniesButtonWidget,
}

export default widget
