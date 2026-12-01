import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import type { OutreachState } from '../data/constants'
import { executeCommand, withoutRequest, type OutreachScope } from './runtime'

export const SET_OUTREACH_STATE_COMMAND = 'prospects.prospect.set_outreach_state'

export async function setProspectOutreachState(
  ctx: CommandRuntimeContext,
  scope: OutreachScope,
  prospectId: string,
  outreachState: OutreachState,
  reason: string,
): Promise<void> {
  await executeCommand<Record<string, unknown>, unknown>(withoutRequest(ctx), SET_OUTREACH_STATE_COMMAND, {
    id: prospectId,
    outreachState,
    reason,
    tenantId: scope.tenantId,
    organizationId: scope.organizationId,
  })
}
