import type { ModuleInfo } from '@open-mercato/shared/modules/registry'

export const metadata: ModuleInfo = {
  name: 'bizdev_agents',
  title: 'BizDev agents',
  version: '0.1.0',
  description:
    'Company scout, company researcher and message drafter code agents, the pipeline processes that chain them with the BizDev domain modules, the pipeline history view, roll-up widgets and golden evals.',
  author: 'Open Mercato Team',
  license: 'Proprietary',
  requires: ['agent_orchestrator', 'workflows', 'customers', 'bizdev_playbooks', 'prospects', 'outreach'],
}
