import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'outreach',
  title: 'Outreach',
  version: '0.1.0',
  description: 'Message drafts with channel limits and the human approval gate, the touch log, follow-up sweep and the booked-call hand-off.',
  author: 'Open Mercato Team',
  license: 'MIT',
  requires: ['customers', 'prospects', 'bizdev_playbooks'],
}
