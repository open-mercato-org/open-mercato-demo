import type { EntityManager } from '@mikro-orm/postgresql'
import { registerCommand, type CommandHandler, type CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { ensureOrganizationScope, ensureTenantScope } from '@open-mercato/shared/lib/commands/scope'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { PIPELINE_RESOURCE_KIND, type PipelineSubjectKind, type ProcessKey } from '../data/constants'
import { pipelineStartCommandSchema, type PipelineStartCommandInput } from '../data/validators'
import { emitBizdevAgentsEvent } from '../events'
import { startBizdevProcess, type StartProcessResult } from '../lib/processStarter'

const SUBJECT_KIND: Record<ProcessKey, PipelineSubjectKind> = { scout: 'strategy', research: 'company', draft: 'prospect' }
const INITIAL_STEP: Record<ProcessKey, string> = { scout: 'scouting', research: 'researching', draft: 'matching' }
const AUDIT_LABELS: Record<ProcessKey, [string, string]> = {
  scout: ['bizdev_agents.audit.scoutStarted', 'Started Find companies (company scout)'],
  research: ['bizdev_agents.audit.researchStarted', 'Started company research (company researcher)'],
  draft: ['bizdev_agents.audit.draftStarted', 'Started hook match and draft (message drafter)'],
}

function parseInput(raw: unknown): PipelineStartCommandInput {
  const parsed = pipelineStartCommandSchema.safeParse(raw ?? {})
  if (!parsed.success) throw new CrudHttpError(400, { error: 'bizdev_agents.errors.invalidInput' })
  return parsed.data
}

function actorOf(ctx: CommandRuntimeContext): string | null {
  const sub = ctx.auth?.sub
  return typeof sub === 'string' && sub.length > 0 ? sub : null
}

export function buildProcessInput(input: PipelineStartCommandInput): Record<string, string> {
  if (input.process === 'scout') return { strategyId: input.subjectId }
  if (input.process === 'research') {
    if (!input.strategyId) throw new CrudHttpError(422, { error: 'bizdev_agents.errors.strategyRequired' })
    return { companyId: input.subjectId, strategyId: input.strategyId }
  }
  return { prospectId: input.subjectId }
}

export type PipelineStartResult = StartProcessResult & { process: ProcessKey; subjectId: string }

const startPipelineCommand: CommandHandler<PipelineStartCommandInput, PipelineStartResult> = {
  id: 'bizdev_agents.pipeline.start',
  isUndoable: false,
  async execute(rawInput, ctx) {
    const input = parseInput(rawInput)
    ensureTenantScope(ctx, input.tenantId)
    ensureOrganizationScope(ctx, input.organizationId)
    const scope = { tenantId: input.tenantId, organizationId: input.organizationId }
    const onBehalfOfUserId = input.onBehalfOfUserId ?? actorOf(ctx)
    const em = (ctx.container.resolve('em') as EntityManager).fork()
    const result = await startBizdevProcess(ctx.container, em, {
      scope,
      process: input.process,
      subject: { kind: SUBJECT_KIND[input.process], id: input.subjectId },
      input: buildProcessInput(input),
      onBehalfOfUserId,
      initialStep: INITIAL_STEP[input.process],
      links: {
        strategyId: input.strategyId ?? (input.process === 'scout' ? input.subjectId : null),
        customerCompanyId: input.companyId ?? (input.process === 'research' ? input.subjectId : null),
        prospectId: input.prospectId ?? (input.process === 'draft' ? input.subjectId : null),
      },
    })
    await emitBizdevAgentsEvent(
      'bizdev_agents.pipeline.started',
      {
        process: input.process,
        subjectId: input.subjectId,
        executionId: result.executionId,
        deduplicated: result.deduplicated,
        onBehalfOfUserId,
        reason: input.reason ?? 'manual',
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
      },
      { persistent: true, tenantId: scope.tenantId, organizationId: scope.organizationId },
    )
    return { ...result, process: input.process, subjectId: input.subjectId }
  },
  buildLog: async ({ input, result }) => {
    const { translate } = await resolveTranslations()
    const parsed = pipelineStartCommandSchema.safeParse(input ?? {})
    const companyId = parsed.success ? parsed.data.companyId ?? (parsed.data.process === 'research' ? parsed.data.subjectId : null) : null
    return {
      actionLabel: translate(...AUDIT_LABELS[result.process]),
      resourceKind: PIPELINE_RESOURCE_KIND,
      resourceId: result.subjectId,
      relatedResourceKind: companyId ? 'customers.company' : null,
      relatedResourceId: companyId,
      tenantId: parsed.success ? parsed.data.tenantId : null,
      organizationId: parsed.success ? parsed.data.organizationId : null,
      payload: { process: result.process, executionId: result.executionId, deduplicated: result.deduplicated },
    }
  },
}

registerCommand(startPipelineCommand)

export default startPipelineCommand
