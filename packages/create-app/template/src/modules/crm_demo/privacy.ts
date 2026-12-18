import type { PrivacyModuleDeclaration } from '@open-mercato/shared/modules/privacy'

export const privacy: PrivacyModuleDeclaration = {
  dataClasses: [],
  exemptTables: {
    crm_demo_orders: {
      reason: 'Demo-only quote requests generated from a fixed pool of fictional .example contacts; removed by the demo reset.',
    },
    crm_demo_settings: {
      reason: 'Per-organization demo configuration (pricing rules, toggles); no personal data.',
    },
  },
}

export default privacy
