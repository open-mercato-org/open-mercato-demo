import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import SelenaThemeWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'selena_demo.injection.selena-theme',
    title: 'Selena brand theme',
    description: 'Applies the Selena colours, font and corner radius to the backend for the Selena demo tenant only.',
  },
  Widget: SelenaThemeWidget,
}

export default widget
