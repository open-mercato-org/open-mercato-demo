import { sendEmail } from '@open-mercato/shared/lib/email/send'
import {
  formatReplyDate,
  parseIntakeSender,
  replyEmailSubject,
  replyFromHeader,
  replyIdempotencyKey,
  resolveReplyEmailCopy,
  sendCustomerReplyEmail,
} from '../lib/replyEmail'

jest.mock('../lib/claimData', () => ({
  loadSelenaClaim: jest.fn(async () => ({
    found: true,
    claimNumber: 'WTY-000007',
    email: 'From: Rui Carvalho <rui.carvalho@construmat-porto.test>\nSubject: Espuma\n\nCorpo',
  })),
}))
jest.mock('@open-mercato/shared/lib/email/send', () => ({ sendEmail: jest.fn(async () => undefined) }))
jest.mock('@open-mercato/shared/lib/email/config', () => ({ resolveDefaultEmailFromAddress: () => 'service@demo.selena.test' }))
jest.mock('@open-mercato/shared/lib/encryption/find', () => ({ findOneWithDecryption: jest.fn(async () => ({ name: 'Anna Kowalska' })) }))
jest.mock('@open-mercato/core/modules/messages/lib/externalEmailBudget', () => ({ assertExternalEmailBudget: jest.fn(async () => undefined) }))
jest.mock('@open-mercato/core/modules/auth/data/entities', () => ({ User: class User {} }))

const reply = {
  language: 'pt',
  subject: 'Reclamação WTY-000007',
  body: 'Caro cliente,\n\nobrigado.',
  attachments: [],
  translationPl: { subject: 'Reklamacja WTY-000007', body: 'Szanowny Panie,\n\ndziękujemy.' },
}
const scope = { tenantId: '67903a29-64d2-4f90-a408-2522b893f197', organizationId: 'd94526d3-377c-4cf8-8ca3-5eb81372ad39' }
const userId = '1f0e5d2c-7a41-4c3b-9d8e-2b6a4f1c0e93'
const claimId = '9f67c3cb-d1dd-4f6d-ad79-b1968cc7b350'

const sendEmailMock = sendEmail as jest.MockedFunction<typeof sendEmail>

beforeEach(() => sendEmailMock.mockClear())

function buildCtx(allowed: boolean, deduplicated = false) {
  const execute = jest.fn(async () => ({ result: { id: 'm1', deduplicated } }))
  const services: Record<string, unknown> = {
    commandBus: { execute },
    rbacService: { userHasAllFeatures: jest.fn(async () => allowed) },
    em: { fork: () => ({}) },
  }
  const ctx = { container: { resolve: (name: string) => services[name] }, auth: { sub: userId, tenantId: scope.tenantId, orgId: scope.organizationId } }
  return { ctx: ctx as never, execute }
}

describe('customer reply e-mail', () => {
  it('reads the sender from the intake comment', () => {
    expect(parseIntakeSender('From: Tomasz Wiśniewski <tomasz@budmax.test>\nSubject: x')).toEqual({ email: 'tomasz@budmax.test', name: 'Tomasz Wiśniewski' })
    expect(parseIntakeSender('From: plain@example.test\n\nbody')).toEqual({ email: 'plain@example.test', name: null })
    expect(parseIntakeSender('Subject: no sender')).toBeNull()
    expect(parseIntakeSender(null)).toBeNull()
  })

  it('keys the message by claim and reply text so a retry does not send twice', () => {
    expect(replyIdempotencyKey(claimId, reply)).toBe(replyIdempotencyKey(claimId, { ...reply }))
    expect(replyIdempotencyKey(claimId, reply)).not.toBe(replyIdempotencyKey(claimId, { ...reply, body: 'edited' }))
  })

  it('composes a public e-mail message linked to the claim', async () => {
    const { ctx, execute } = buildCtx(true)
    await expect(sendCustomerReplyEmail(ctx, scope, claimId, reply)).resolves.toBe('queued')
    expect(execute).toHaveBeenCalledWith('messages.messages.compose', expect.objectContaining({
      input: expect.objectContaining({
        visibility: 'public',
        externalEmail: 'rui.carvalho@construmat-porto.test',
        externalName: 'Rui Carvalho',
        recipients: [],
        subject: reply.subject,
        body: reply.body,
        sendViaEmail: false,
        objects: [{ entityModule: 'selena_demo', entityType: 'claim', entityId: claimId }],
        userId,
      }),
    }))
  })

  it('sends the Selena template in the customer language, signed by the approving employee', async () => {
    const { ctx } = buildCtx(true)
    await sendCustomerReplyEmail(ctx, scope, claimId, reply)
    expect(sendEmailMock).toHaveBeenCalledTimes(1)
    expect(sendEmailMock).toHaveBeenCalledWith(expect.objectContaining({
      to: 'rui.carvalho@construmat-porto.test',
      subject: reply.subject,
      from: '"Anna Kowalska, Serviço Técnico Selena" <service@demo.selena.test>',
      replyTo: 'service@demo.selena.test',
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      delivery: 'queued',
    }))
  })

  it('does not send the e-mail again for a deduplicated message', async () => {
    const { ctx } = buildCtx(true, true)
    await expect(sendCustomerReplyEmail(ctx, scope, claimId, reply)).resolves.toBe('queued')
    expect(sendEmailMock).not.toHaveBeenCalled()
  })

  it('builds the template details', () => {
    expect(resolveReplyEmailCopy('pt-BR').department).toBe('Serviço Técnico Selena')
    expect(resolveReplyEmailCopy('xx').department).toBe('Selena Technical Service')
    expect(replyEmailSubject('Espuma', 'WTY-000007')).toBe('[WTY-000007] Espuma')
    expect(replyEmailSubject('Reclamação WTY-000007', 'WTY-000007')).toBe('Reclamação WTY-000007')
    expect(replyFromHeader('Ann "A" <x>', 'Dept', 'a@b.test')).toBe('"Ann A x, Dept" <a@b.test>')
    expect(replyFromHeader(null, 'Dept', null)).toBeUndefined()
    expect(formatReplyDate(new Date('2026-12-11T10:00:00Z'), 'pl')).toBe('11 grudnia 2026')
  })

  it('skips the e-mail when the user may not send e-mail messages', async () => {
    const { ctx, execute } = buildCtx(false)
    await expect(sendCustomerReplyEmail(ctx, scope, claimId, reply)).resolves.toBe('not_permitted')
    expect(execute).not.toHaveBeenCalled()
    expect(sendEmailMock).not.toHaveBeenCalled()
  })
})
