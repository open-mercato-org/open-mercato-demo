import { SELENA_BRAND, selenaThemeCss, selenaThemeTokens } from '../lib/brandTheme'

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

describe('selena brand stylesheet', () => {
  it('hides the default logo and chamfers primary buttons only under the theme attribute', () => {
    const css = selenaThemeCss()
    expect(css).toContain('html[data-selena-theme="on"] div:has(> a[href="/backend"] > img)')
    expect(css).toContain('[data-slot="button"].bg-primary:focus-visible { clip-path: none;')
    expect(css.split('\n').every((rule) => rule.startsWith('html[data-selena-theme="on"]'))).toBe(true)
  })
})
