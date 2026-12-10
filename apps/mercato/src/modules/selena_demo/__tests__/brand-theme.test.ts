import { SELENA_BRAND, selenaThemeTokens } from '../lib/brandTheme'

describe('selena brand theme', () => {
  it('sets the Selena colours in light mode', () => {
    const tokens = selenaThemeTokens(false)
    expect(tokens['--primary']).toBe(SELENA_BRAND.navy)
    expect(tokens['--ring']).toBe(SELENA_BRAND.blue)
    expect(tokens['--font-sans']).toContain('Source Sans 3')
  })

  it('keeps the default dark palette and only swaps font and radius', () => {
    const tokens = selenaThemeTokens(true)
    expect(tokens['--primary']).toBeUndefined()
    expect(tokens['--radius']).toBe('0.25rem')
  })
})
