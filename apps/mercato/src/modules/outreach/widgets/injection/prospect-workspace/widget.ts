import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import ProspectWorkspaceWidget from './widget.client'

const widget: InjectionWidgetModule<unknown, unknown> = {
  metadata: {
    id: 'outreach.injection.prospect-workspace',
    title: 'Outreach workspace',
    description: 'Inline outreach for one prospect: the agent draft with approve/edit/discard, the touch timeline and touch logging.',
    features: ['outreach.view'],
    requiredModules: ['prospects'],
    priority: 50,
    enabled: true,
  },
  Widget: ProspectWorkspaceWidget,
}

export default widget
