import type { ModuleSetupConfig } from '@open-mercato/shared/modules/setup'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { getTelemetryRuntime } from '@open-mercato/shared/lib/telemetry/runtime'
import { enableNdaReviewWorkflowCommands, seedNdaReviewWorkflowDefinition } from './lib/seeds'
import { seedLegalReviewDemoData } from './lib/demoSeeds'
import { createLegalCaseDemoPorts, seedLegalCaseDemoData } from './lib/caseDemoSeeds'

const logger = createLogger('legal_review').child({ component: 'setup' })

export const setup: ModuleSetupConfig = {
  defaultRoleFeatures: {
    superadmin: ['legal_review.*'],
    admin: [
      'legal_review.matters.view',
      'legal_review.matters.manage',
      'legal_review.cases.view',
      'legal_review.cases.manage',
    ],
    employee: ['legal_review.matters.view', 'legal_review.cases.view'],
  },

  seedExamples: async (ctx) => {
    const scope = { tenantId: ctx.tenantId, organizationId: ctx.organizationId }
    await seedNdaReviewWorkflowDefinition(ctx.em, scope)
    await seedLegalReviewDemoData(ctx.em, scope)
    try {
      await seedLegalCaseDemoData(ctx.em, scope, createLegalCaseDemoPorts(ctx.container, ctx.em, scope))
    } catch (error) {
      getTelemetryRuntime()?.reportError(error, { module: 'legal_review', code: 'legal_review.seed_cases_failed' })
      logger.warn('could not seed the legal cases demo; run `mercato legal_review seed-demo` later', {
        tenantId: ctx.tenantId,
        err: error,
      })
    }
    try {
      await enableNdaReviewWorkflowCommands(ctx.container, ctx.tenantId)
    } catch (error) {
      getTelemetryRuntime()?.reportError(error, {
        module: 'legal_review',
        code: 'legal_review.seed_command_enablement_failed',
      })
      logger.warn('could not enable the NDA review workflow commands; enable them in Workflows settings', {
        tenantId: ctx.tenantId,
        err: error,
      })
    }
  },
}

export default setup
