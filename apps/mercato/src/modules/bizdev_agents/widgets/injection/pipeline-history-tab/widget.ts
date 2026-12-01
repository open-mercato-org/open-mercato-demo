import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import PipelineHistoryTabWidget from './widget.client'

const widget: InjectionWidgetModule<unknown, unknown> = {
  metadata: {
    id: 'bizdev_agents.injection.pipeline-history-tab',
    title: 'Pipeline history',
    description: 'The BizDev pipeline stepper and the audit trail of every step, labelled Agent or Person.',
    features: ['bizdev_agents.history.view'],
    requiredModules: ['customers'],
    priority: 30,
    enabled: true,
  },
  Widget: PipelineHistoryTabWidget,
}

export default widget
