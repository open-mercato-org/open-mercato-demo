import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import CompanyFactsTabWidget from './widget.client'

const widget: InjectionWidgetModule<unknown, unknown> = {
  metadata: {
    id: 'prospects.injection.company-facts-tab',
    title: 'BizDev facts',
    description: 'Facts with source, date and confidence recorded on the company, with confirm and reject for Likely facts.',
    features: ['prospects.view'],
    requiredModules: ['customers'],
    priority: 40,
    enabled: true,
  },
  Widget: CompanyFactsTabWidget,
}

export default widget
