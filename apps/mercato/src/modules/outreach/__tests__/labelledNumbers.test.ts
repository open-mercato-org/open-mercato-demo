import { checkLabelledNumbers, extractNumericTokens, normalizeNumericToken } from '../lib/labelledNumbers'

const dispatch = [{ key: 'dispatch_time', label: 'Dispatch planning time', value: '-32', unit: '%' }]
const onboarding = [
  { key: 'onboarding_before', label: 'Before', value: '9', unit: 'days' },
  { key: 'onboarding_after', label: 'After', value: '2', unit: 'days' },
]
const customs = [{ key: 'documents_per_month', label: 'Documents', value: '14,000', unit: 'documents' }]

describe('labelled numbers', () => {
  it('normalises signs, separators and percent', () => {
    expect(normalizeNumericToken('−32%')).toBe('-32%')
    expect(normalizeNumericToken('-32 %')).toBe('-32%')
    expect(normalizeNumericToken('14,000')).toBe('14000')
    expect(normalizeNumericToken('14.000')).toBe('14000')
    expect(normalizeNumericToken('14 000')).toBe('14000')
    expect(normalizeNumericToken('+18%')).toBe('18%')
    expect(normalizeNumericToken('3,5')).toBe('3.5')
  })

  it('accepts −32% with a unicode minus for a -32% figure', () => {
    const result = checkLabelledNumbers(['Cut dispatch planning time by −32% in a quarter.'], dispatch)
    expect(result.ok).toBe(true)
    expect(result.figuresUsed.map((figure) => figure.key)).toEqual(['dispatch_time'])
  })

  it('accepts an unsigned 32% for a -32% figure but refuses an explicit wrong sign', () => {
    expect(checkLabelledNumbers(['cut by 32%'], dispatch).ok).toBe(true)
    expect(checkLabelledNumbers(['grew by +32%'], dispatch).ok).toBe(false)
    expect(checkLabelledNumbers(['raised by +18%'], [{ key: 'pick', value: '+18', unit: '%' }]).ok).toBe(true)
    expect(checkLabelledNumbers(['fell by -18%'], [{ key: 'pick', value: '+18', unit: '%' }]).ok).toBe(false)
  })

  it('refuses 45% when it is not a published figure and lists the allowed ones', () => {
    const result = checkLabelledNumbers(['We cut planning time by 45%.'], dispatch)
    expect(result.ok).toBe(false)
    expect(result.offenders[0]).toMatchObject({ token: '45%', normalized: '45%' })
    expect(result.allowed).toEqual(['-32%'])
  })

  it('treats 14,000 and 14.000 as the same figure', () => {
    expect(checkLabelledNumbers(['14,000 documents a month'], customs).ok).toBe(true)
    expect(checkLabelledNumbers(['14.000 Dokumente pro Monat'], customs).ok).toBe(true)
    expect(checkLabelledNumbers(['14,500 documents a month'], customs).ok).toBe(false)
  })

  it('checks "9 days" against figures with a unit', () => {
    expect(checkLabelledNumbers(['onboarding from 9 days to 2'], onboarding).ok).toBe(true)
    const refused = checkLabelledNumbers(['onboarding in 9 days'], dispatch)
    expect(refused.ok).toBe(false)
    expect(refused.offenders[0].normalized).toBe('9')
  })

  it('ignores standalone years and ordinals', () => {
    expect(extractNumericTokens('Since 2026 and in 1999')).toEqual([])
    expect(extractNumericTokens('your 1st quarter, 2nd site, 3rd lane, 4th hub')).toEqual([])
    expect(checkLabelledNumbers(['In 2026 you became the 1st 3PL to grow'], dispatch).ok).toBe(true)
  })

  it('still checks a year-like value with a percent sign', () => {
    expect(extractNumericTokens('2026%').map((token) => token.normalized)).toEqual(['2026%'])
  })

  it('checks the subject as well as the body', () => {
    const result = checkLabelledNumbers(['Save 50%', 'cut by −32%'], dispatch)
    expect(result.ok).toBe(false)
    expect(result.offenders[0].token).toBe('50%')
  })
})
