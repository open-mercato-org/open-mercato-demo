import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { CrudHttpError } from '@open-mercato/shared/lib/crud/errors'
import { AgentProposal } from '@open-mercato/enterprise/modules/agent_orchestrator/data/entities'
import type { CustomerReplyProposal } from '../data/validators'
import { loadClaimInsight } from './claimInsight'
import type { NordisRouteContext } from './routeContext'
import { extractReplyFromProposalPayload } from './workflowCommands'

export type PendingReplyProposal = {
  proposal: AgentProposal
  reply: CustomerReplyProposal
  organizationId: string
  tenantId: string
}

type Translate = (key: string, fallback?: string) => string

export function readFirstOptionId(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null
  const options = (payload as { options?: unknown }).options
  if (!Array.isArray(options)) return null
  const first: unknown = options[0]
  if (!first || typeof first !== 'object') return null
  const id = (first as { id?: unknown }).id
  return typeof id === 'string' ? id : null
}

export async function loadPendingReplyProposal(
  context: NordisRouteContext,
  claimId: string,
  translate: Translate,
): Promise<PendingReplyProposal> {
  const organizationId = context.selectedOrganizationId
  if (!organizationId) {
    throw new CrudHttpError(400, { error: translate('nordis_demo.errors.organizationRequired', 'Select an organization') })
  }
  const scope = { tenantId: context.tenantId, organizationId }
  const insight = await loadClaimInsight(context.em.fork(), scope, claimId)
  if (!insight) {
    throw new CrudHttpError(404, { error: translate('nordis_demo.errors.claimNotFound', 'Claim not found') })
  }
  const noPendingReply = () => new CrudHttpError(409, {
    error: translate('nordis_demo.errors.noPendingReply', 'This claim has no reply waiting for approval'),
  })
  if (!insight.replyProposalId) throw noPendingReply()
  const [proposal] = await findWithDecryption(
    context.em.fork(),
    AgentProposal,
    { id: insight.replyProposalId, tenantId: scope.tenantId, organizationId, disposition: 'pending', deletedAt: null },
    { limit: 1 },
    scope,
  )
  if (!proposal) throw noPendingReply()
  const reply = extractReplyFromProposalPayload(proposal.payload, claimId)
  if (!reply) throw noPendingReply()
  return { proposal, reply, organizationId, tenantId: scope.tenantId }
}
