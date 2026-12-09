import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import CompanyAgentActivityWidget from './widget.client'

const widget: InjectionWidgetModule<unknown, unknown> = {
  metadata: {
    id: 'bizdev_agents.injection.company-agent-activity',
    title: 'Research activity',
    description: 'Shows what the company researcher is doing in the background for the company: pages read and the facts it saved.',
    features: ['bizdev_agents.history.view'],
    requiredModules: ['prospects'],
    priority: 50,
    enabled: true,
  },
  Widget: CompanyAgentActivityWidget,
}

export default widget
