import { messageDraftResultSchema } from '../data/validators'
import { resolveBizdevAutoStart } from '../lib/autoStart'
import { REPAIRABLE_MARKER, UNLABELLED_MARKER, scriptedDraftOutput, scriptedResponse, testDoublesEnabled } from '../lib/testDoubles'
import { validateDraft } from '../lib/drafting'

const FIGURES = [{ key: 'dispatch_time', label: 'Dispatch planning time', value: '-32', unit: '%' }]
const FACT = '11111111-1111-4111-8111-111111111111'

function drafterInput(companyName: string, repair: unknown = null) {
  return {
    company: { name: companyName },
    hook: { title: 'Dispatch automation', figures: ['Dispatch planning time: -32%'] },
    limits: { body: 299, subject: null },
    facts: [{ id: FACT, value: 'the new COO role' }],
    repair,
  }
}

describe('integration test doubles', () => {
  it('can never be enabled outside tests or integration runs', () => {
    expect(testDoublesEnabled({ OM_BIZDEV_TEST_DOUBLES: '1', NODE_ENV: 'production' })).toBe(false)
    expect(testDoublesEnabled({ NODE_ENV: 'test' })).toBe(false)
    expect(testDoublesEnabled({ OM_BIZDEV_TEST_DOUBLES: '1', NODE_ENV: 'production', OM_INTEGRATION_TEST: 'true' })).toBe(true)
    expect(testDoublesEnabled({ OM_BIZDEV_TEST_DOUBLES: '1', NODE_ENV: 'test' })).toBe(true)
  })

  it('auto-start is on by default and off in integration runs unless asked for', () => {
    expect(resolveBizdevAutoStart({})).toBe(true)
    expect(resolveBizdevAutoStart({ OM_INTEGRATION_TEST: 'true' })).toBe(false)
    expect(resolveBizdevAutoStart({ OM_BIZDEV_TEST_DOUBLES: '1' })).toBe(false)
    expect(resolveBizdevAutoStart({ OM_INTEGRATION_TEST: 'true', OM_BIZDEV_AUTO_START: 'true' })).toBe(true)
  })

  it('routes by the agent id in the system prompt', () => {
    const output = scriptedResponse([
      { role: 'system', content: '# Message drafter (bizdev_agents.message_drafter)' },
      { role: 'user', content: JSON.stringify(drafterInput('Example')) },
    ])
    expect(messageDraftResultSchema.safeParse(output).success).toBe(true)
  })

  it('scripts a passing draft, a repairable one and one that fails twice', () => {
    const check = (input: Record<string, unknown>) =>
      validateDraft({ result: scriptedDraftOutput(input), channel: 'linkedin_connection_note', figures: FIGURES, confirmedFactIds: [FACT] }).ok
    expect(check(drafterInput('Example'))).toBe(true)
    expect(check(drafterInput(`Example ${REPAIRABLE_MARKER}`))).toBe(false)
    expect(check(drafterInput(`Example ${REPAIRABLE_MARKER}`, { error: 'x' }))).toBe(true)
    expect(check(drafterInput(`Example ${UNLABELLED_MARKER}`))).toBe(false)
    expect(check(drafterInput(`Example ${UNLABELLED_MARKER}`, { error: 'x' }))).toBe(false)
  })
})
