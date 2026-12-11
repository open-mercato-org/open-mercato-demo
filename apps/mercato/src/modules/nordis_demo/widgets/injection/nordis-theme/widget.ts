import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import NordisThemeWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'nordis_demo.injection.nordis-theme',
    title: 'Nordis brand theme',
    description: 'Applies the Nordis colours, font and corner radius to the backend for the Nordis demo tenant only.',
  },
  Widget: NordisThemeWidget,
}

export default widget
