import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import CrmDemoThemeWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'crm_demo.injection.theme',
    title: 'Smart CRM demo theme',
    description: 'Applies the monochrome Smart CRM prototype look (Geist font, neutral palette, radii) to the backend.',
    features: ['crm_demo.view'],
  },
  Widget: CrmDemoThemeWidget,
}

export default widget
