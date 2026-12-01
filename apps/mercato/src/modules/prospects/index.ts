import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'prospects',
  title: 'Prospects',
  version: '0.1.0',
  description: 'Prospect profiles on CRM companies: facts, seats, team connections, warmth, deterministic scoring, ownership and the work list.',
  author: 'Open Mercato Team',
  license: 'MIT',
  requires: ['customers'],
}
