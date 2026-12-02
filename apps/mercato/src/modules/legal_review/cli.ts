import type { EntityManager } from '@mikro-orm/postgresql'
import { parseModuleCliOptions } from '@open-mercato/shared/lib/cli/parseModuleCliOptions'
import { createRequestContainer } from '@open-mercato/shared/lib/di/container'
import type { ModuleCli } from '@open-mercato/shared/modules/registry'
import { seedLegalReviewDemoData } from './lib/demoSeeds'
import { createLegalCaseDemoPorts, seedLegalCaseDemoData } from './lib/caseDemoSeeds'

const SEED_DEMO_USAGE = 'Usage: mercato legal_review seed-demo --tenant <tenantId> --org <organizationId>'

const seedDemoCommand: ModuleCli = {
  command: 'seed-demo',
  async run(rest) {
    const args = parseModuleCliOptions(rest, { flagValue: undefined })
    const tenantId = String(args.tenantId ?? args.tenant ?? '')
    const organizationId = String(args.organizationId ?? args.org ?? args.orgId ?? '')
    if (!tenantId || !organizationId) {
      console.error(SEED_DEMO_USAGE)
      process.exitCode = 2
      return
    }
    const container = await createRequestContainer()
    try {
      const em = container.resolve<EntityManager>('em')
      const scope = { tenantId, organizationId }
      const result = await em.transactional((tem) => seedLegalReviewDemoData(tem as EntityManager, scope))
      if (result.seeded) {
        console.log(
          `NDA review demo data seeded: ${Object.keys(result.documentIds).length} documents, playbook ${result.playbookId}`,
        )
      } else {
        console.log('NDA review demo data already exists in this organization; skipped.')
      }
      const caseEm = em.fork()
      const cases = await seedLegalCaseDemoData(caseEm, scope, createLegalCaseDemoPorts(container, caseEm, scope))
      if (cases.seeded) {
        console.log(
          `Legal cases demo seeded: ${Object.keys(cases.caseIds).length} cases, ${Object.keys(cases.lawyerIds).length} lawyers, ${Object.keys(cases.companyIds).length} clients, ${Object.keys(cases.meetingIds).length} meetings, ${cases.documentIds.length} documents`,
        )
      } else {
        console.log('Legal cases demo data already exists in this organization; skipped.')
      }
    } finally {
      const disposable = container as unknown as { dispose?: () => Promise<void> }
      if (typeof disposable.dispose === 'function') await disposable.dispose()
    }
  },
}

const legalReviewCli = [seedDemoCommand]

export default legalReviewCli
