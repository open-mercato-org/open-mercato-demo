import type { ModuleInjectionTable } from '@open-mercato/shared/modules/widgets/injection'

/**
 * legal_review module injection table.
 *
 * - Legal matter header on the document page (`detail:documents.document:header`).
 * - "Legal cases" tab on the CRM company page (`detail:customers.company:tabs`).
 * - "Legal meeting" calendar event type (`calendar:customers.event-types`); its
 *   panel is a component override in `widgets/components.ts`.
 */
export const injectionTable: ModuleInjectionTable = {
  'detail:documents.document:header': [
    {
      widgetId: 'legal_review.injection.matter-header',
      priority: 100,
    },
  ],
  'detail:customers.company:tabs': [
    {
      widgetId: 'legal_review.injection.company-cases-tab',
      kind: 'tab',
      groupLabel: 'legal_review.cases.companyTab.title',
      icon: 'scale',
      priority: -30,
    },
  ],
  'calendar:customers.event-types': [
    {
      widgetId: 'legal_review.injection.calendar-legal-meeting',
    },
  ],
}

export default injectionTable
