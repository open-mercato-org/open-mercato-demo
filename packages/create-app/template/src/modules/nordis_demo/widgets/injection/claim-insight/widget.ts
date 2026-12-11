import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import ClaimInsightWidget from './widget.client'

const widget: InjectionWidgetModule<{ path?: string }> = {
  metadata: {
    id: 'nordis_demo.injection.claim-insight',
    title: 'Nordis claim insight',
    description: 'Milestones, gate result, evidence and the original e-mail on the warranty claim detail page.',
    features: ['nordis_demo.view', 'warranty_claims.claim.view'],
    requiredModules: ['warranty_claims'],
  },
  Widget: ClaimInsightWidget,
}

export default widget
