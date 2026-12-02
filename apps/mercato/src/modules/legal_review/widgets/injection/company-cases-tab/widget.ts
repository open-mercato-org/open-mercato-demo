import type { InjectionWidgetModule } from '@open-mercato/shared/modules/widgets/injection'
import CompanyCasesTab, { type CompanyCasesContext } from './widget.client'

/**
 * "Legal cases" tab on the CRM company detail page (`detail:customers.company:tabs`).
 * Lists the client's legal cases; the company page passes `{ resourceKind, resourceId }`.
 */
const widget: InjectionWidgetModule<CompanyCasesContext, unknown> = {
  metadata: {
    id: 'legal_review.injection.company-cases-tab',
    title: 'Legal cases',
    description: 'Legal cases of this client company.',
    features: ['legal_review.cases.view'],
    priority: 30,
    enabled: true,
  },
  Widget: CompanyCasesTab,
}

export default widget
