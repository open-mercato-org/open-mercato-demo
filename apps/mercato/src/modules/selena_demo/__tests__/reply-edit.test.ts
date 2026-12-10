import { SELENA_CUSTOMER_REPLY_ACTION, SELENA_GOODWILL_ACTION } from '../data/validators'
import { buildReplyTranslationPrompt, isReplyEdited, replaceReplyInProposalPayload } from '../lib/replyEdit'
import { extractReplyFromProposalPayload } from '../lib/workflowCommands'

const CLAIM_ID = '00000000-0000-4000-8000-000000000001'

const reply = {
  language: 'pt',
  subject: 'Reclamação WTY-7',
  body: 'Caro cliente,\n\nObrigado.',
  attachments: ['FOAM-PRO65-W'],
  translationPl: { subject: 'Reklamacja WTY-7', body: 'Szanowny Kliencie,\n\nDziękujemy.' },
}

const goodwill = { type: SELENA_GOODWILL_ACTION, payload: { claimId: CLAIM_ID, goodwill: { customerId: 'c1', sku: 'FOAM-PRO65-W', discountPct: 8, validUntil: '2027-03-01' } } }

function payload() {
  return {
    options: [
      { id: 'opt-1', label: 'Reply', actions: [{ type: SELENA_CUSTOMER_REPLY_ACTION, payload: { claimId: CLAIM_ID, reply } }, goodwill] },
      { id: 'opt-2', label: 'Other', actions: [{ type: SELENA_CUSTOMER_REPLY_ACTION, payload: { claimId: CLAIM_ID, reply } }] },
    ],
  }
}

const edit = {
  subject: 'Nova linha de assunto',
  body: 'Texto novo',
  translationPl: { subject: 'Nowy temat', body: 'Nowy tekst' },
}

describe('replaceReplyInProposalPayload', () => {
  it('replaces the reply of the selected option and keeps language, attachments and remedies', () => {
    const original = payload()
    const next = replaceReplyInProposalPayload(original, CLAIM_ID, 'opt-1', edit)
    expect(next).not.toBeNull()
    const updated = extractReplyFromProposalPayload(next, CLAIM_ID)
    expect(updated).toEqual({ ...reply, subject: edit.subject, body: edit.body, translationPl: edit.translationPl })
    const options = (next as { options: Array<{ actions: unknown[] }> }).options
    expect(options[0].actions[1]).toEqual(goodwill)
    expect(options[1]).toEqual(original.options[1])
    expect(extractReplyFromProposalPayload(original, CLAIM_ID)).toEqual(reply)
  })

  it('returns null when no reply action matches the claim', () => {
    expect(replaceReplyInProposalPayload(payload(), '00000000-0000-4000-8000-000000000009', 'opt-1', edit)).toBeNull()
    expect(replaceReplyInProposalPayload(null, CLAIM_ID, 'opt-1', edit)).toBeNull()
  })

  it('rewrites a flat actions payload', () => {
    const next = replaceReplyInProposalPayload({ actions: [{ type: SELENA_CUSTOMER_REPLY_ACTION, payload: { claimId: CLAIM_ID, reply } }] }, CLAIM_ID, null, edit)
    expect(extractReplyFromProposalPayload(next, CLAIM_ID)?.body).toBe('Texto novo')
  })
})

describe('isReplyEdited', () => {
  it('ignores surrounding whitespace', () => {
    expect(isReplyEdited(reply, { subject: reply.subject, body: `${reply.body}  `, translationPl: reply.translationPl })).toBe(false)
    expect(isReplyEdited(reply, edit)).toBe(true)
  })
})

describe('buildReplyTranslationPrompt', () => {
  it('fences the source text and names both languages', () => {
    const prompt = buildReplyTranslationPrompt({ sourceLanguage: 'pl', targetLanguage: 'pt', text: { subject: 'Temat', body: 'Treść' }, reference: null })
    expect(prompt).toContain('from language "pl" to language "pt"')
    expect(prompt).toContain('<source>\nSubject: Temat\nTreść\n</source>')
    expect(prompt).not.toContain('<previous_translation>')
  })
})
