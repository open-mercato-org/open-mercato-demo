import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import NordisBrandWidget from './widget.client'

const widget: InjectionWidgetModule = {
  metadata: {
    id: 'nordis_demo.injection.nordis-brand',
    title: 'Nordis brand block',
    description: 'Nordis wordmark at the top of the sidebar for the Nordis demo tenant only.',
  },
  Widget: NordisBrandWidget,
}

export default widget
