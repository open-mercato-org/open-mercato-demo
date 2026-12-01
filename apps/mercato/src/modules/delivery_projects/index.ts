import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'delivery_projects',
  title: 'Delivery Projects',
  version: '0.1.0',
  description: 'Turns a booked call into a CRM lead and a won BizDev deal into a delivery project with a team and milestones.',
  author: 'Open Mercato Team',
  license: 'MIT',
  requires: ['customers'],
}
