import { getNordisClaimFixture } from '../lib/fixtures'
import { buildClaimHeadline, buildClaimNotes, fixtureToInboundMessage } from '../lib/inbound'

describe('nordis_demo inbound claim text', () => {
  it('keeps the claim headline to the e-mail subject', () => {
    const message = fixtureToInboundMessage(getNordisClaimFixture('PT-1'))
    const headline = buildClaimHeadline(message)
    expect(headline).toBe(message.subject.trim())
    expect(headline).not.toContain('\n')
    expect(headline.length).toBeLessThanOrEqual(300)
  })

  it('stores the full e-mail with a From header for the intake comment', () => {
    const message = fixtureToInboundMessage(getNordisClaimFixture('PL-1'))
    const notes = buildClaimNotes(message)
    expect(notes.startsWith('From: ')).toBe(true)
    expect(notes).toContain(message.body)
  })
})
