import { TRIGGER_KEY_PATTERN } from '../data/validators'
import { deriveTriggerKey } from '../lib/triggerKey'

describe('deriveTriggerKey', () => {
  it('prefixes a snake_case slug of the label', () => {
    expect(deriveTriggerKey('New COO hired')).toBe('trigger:new_coo_hired')
  })

  it('strips diacritics and punctuation', () => {
    expect(deriveTriggerKey('  Nowy dyrektor łańcucha dostaw — Q3!  ')).toBe('trigger:nowy_dyrektor_lancucha_dostaw_q3')
    expect(deriveTriggerKey('Größere Flotte')).toBe('trigger:grossere_flotte')
  })

  it('returns an empty key for labels without usable characters', () => {
    expect(deriveTriggerKey('')).toBe('')
    expect(deriveTriggerKey('—!?')).toBe('')
  })

  it('always produces a key accepted by the validator', () => {
    for (const label of ['New COO hired', 'Fleet +20%', 'x'.repeat(400), 'Série B funding']) {
      expect(deriveTriggerKey(label)).toMatch(TRIGGER_KEY_PATTERN)
    }
  })
})
