import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import StrategyAgentActivityWidget from './widget.client'

const widget: InjectionWidgetModule<unknown, unknown> = {
  metadata: {
    id: 'bizdev_agents.injection.strategy-agent-activity',
    title: 'Agent activity',
    description: 'Shows what the company scout is doing in the background for the strategy: live searches, pages read and the result.',
    features: ['bizdev_agents.history.view'],
    requiredModules: ['bizdev_playbooks'],
    priority: 50,
    enabled: true,
  },
  Widget: StrategyAgentActivityWidget,
}

export default widget
