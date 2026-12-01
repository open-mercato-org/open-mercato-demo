import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import PersonProspectCardWidget from './widget.client'

const widget: InjectionWidgetModule<unknown, unknown> = {
  metadata: {
    id: 'prospects.injection.person-prospect-card',
    title: 'Prospect',
    description: 'Score card, warmth and ownership of the person as a BizDev prospect, with the company facts.',
    features: ['prospects.view'],
    requiredModules: ['customers'],
    priority: 40,
    enabled: true,
  },
  Widget: PersonProspectCardWidget,
}

export default widget
