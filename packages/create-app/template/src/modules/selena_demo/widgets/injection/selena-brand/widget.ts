import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import SelenaBrandWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'selena_demo.injection.selena-brand',
    title: 'Selena brand block',
    description: 'Selena wordmark at the top of the sidebar for the Selena demo tenant only.',
  },
  Widget: SelenaBrandWidget,
}

export default widget
