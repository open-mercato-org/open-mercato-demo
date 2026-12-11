import { createHash } from 'node:crypto'
import type { EntityManager } from '@mikro-orm/postgresql'
import type { CommandBus, CommandRuntimeContext } from '@open-mercato/shared/lib/commands'
import { createLogger } from '@open-mercato/shared/lib/logger'
import { reportError } from '@open-mercato/telemetry'
import type { CustomerReplyProposal } from '../data/validators'
import { loadIntakeEmail } from './claimData'
import type { SelenaCommandScope } from './workflowCommands'

const logger = createLogger('selena_demo').child({ component: 'reply-email' })

export const SELENA_CLAIM_MESSAGE_OBJECT = { entityModule: 'selena_demo', entityType: 'claim' } as const

const SENDER_LINE = /^From:\s*(?:(.+?)\s*<([^<>\s]+@[^<>\s]+)>|([^<>\s]+@[^<>\s]+))\s*$/m
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type IntakeSender = { email: string; name: string | null }

export function parseIntakeSender(intake: string | null): IntakeSender | null {
  const match = intake?.match(SENDER_LINE)
  if (!match) return null
  const email = (match[2] ?? match[3] ?? '').trim()
  if (!email) return null
  return { email, name: match[1]?.trim() || null }
}

export function replyIdempotencyKey(claimId: string, reply: Pick<CustomerReplyProposal, 'subject' | 'body'>): string {
  const digest = createHash('sha256').update(`${reply.subject}\n${reply.body}`).digest('hex').slice(0, 16)
  return `selena-reply:${claimId}:${digest}`
}

type RbacLike = { userHasAllFeatures: (userId: string, features: string[], scope: { tenantId: string; organizationId: string }) => Promise<boolean> }

export type ReplyEmailOutcome = 'queued' | 'no_sender' | 'no_recipient' | 'not_permitted' | 'failed'

/**
 * Sends the approved customer reply as a public message to the claim's sender
 * through the Messages module. The message shows in Messages linked to the claim,
 * and the Communications Hub delivers it with the organization's system e-mail
 * channel (SMTP to Mailpit in the local demo). A failure never undoes the
 * recorded reply: the claim comment is the record, the e-mail is a side effect.
 */
export async function sendCustomerReplyEmail(
  ctx: CommandRuntimeContext,
  scope: SelenaCommandScope,
  claimId: string,
  reply: CustomerReplyProposal,
): Promise<ReplyEmailOutcome> {
  const userId = ctx.auth?.sub
  if (!userId || !UUID.test(userId)) {
    logger.warn('customer reply e-mail skipped: no acting user', { claimId })
    return 'no_sender'
  }
  try {
    const em = ctx.container.resolve<EntityManager>('em').fork()
    const recipient = parseIntakeSender(await loadIntakeEmail(em, scope, claimId))
    if (!recipient) {
      logger.warn('customer reply e-mail skipped: no sender address on the claim', { claimId })
      return 'no_recipient'
    }
    const rbac = ctx.container.resolve<RbacLike>('rbacService')
    if (!(await rbac.userHasAllFeatures(userId, ['messages.compose', 'messages.email'], scope))) {
      logger.warn('customer reply e-mail skipped: user may not send e-mail messages', { claimId })
      return 'not_permitted'
    }
    const commandBus = ctx.container.resolve<CommandBus>('commandBus')
    await commandBus.execute('messages.messages.compose', {
      input: {
        type: 'messages.defaultWithObjects',
        visibility: 'public',
        externalEmail: recipient.email,
        externalName: recipient.name ?? undefined,
        recipients: [],
        subject: reply.subject,
        body: reply.body,
        bodyFormat: 'text',
        sendViaEmail: true,
        sourceEntityType: 'selena_demo:claim',
        sourceEntityId: claimId,
        objects: [{ ...SELENA_CLAIM_MESSAGE_OBJECT, entityId: claimId }],
        tenantId: scope.tenantId,
        organizationId: scope.organizationId,
        userId,
        idempotencyKey: replyIdempotencyKey(claimId, reply),
      },
      ctx: {
        container: ctx.container,
        auth: ctx.auth ?? null,
        organizationScope: null,
        selectedOrganizationId: scope.organizationId,
        organizationIds: [scope.organizationId],
      },
    })
    return 'queued'
  } catch (error) {
    logger.warn('customer reply e-mail failed', { claimId, error: error instanceof Error ? error.message : String(error) })
    reportError(error, { module: 'selena_demo', code: 'selena_demo.reply_email_failed', logger })
    return 'failed'
  }
}
