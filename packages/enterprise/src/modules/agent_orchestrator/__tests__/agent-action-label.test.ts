import { deriveAgentActionLabel } from '../lib/runtime/nativeAgentRunner'

describe('deriveAgentActionLabel', () => {
  it('reads the search query or fetched url', () => {
    expect(deriveAgentActionLabel({ query: '3PL companies Poland', limit: 5 })).toBe('3PL companies Poland')
    expect(deriveAgentActionLabel({ url: 'https://www.dachser.com' })).toBe('https://www.dachser.com')
    expect(deriveAgentActionLabel({ q: 'freight' })).toBe('freight')
  })

  it('returns null for arguments without a narratable string', () => {
    expect(deriveAgentActionLabel(undefined)).toBeNull()
    expect(deriveAgentActionLabel('raw')).toBeNull()
    expect(deriveAgentActionLabel({ companyId: 'abc' })).toBeNull()
    expect(deriveAgentActionLabel({ query: '' })).toBeNull()
  })

  it('clips long labels so the SSE frame stays small', () => {
    const label = deriveAgentActionLabel({ query: 'x'.repeat(500) })
    expect(label).toHaveLength(120)
    expect(label?.endsWith('…')).toBe(true)
  })
})
