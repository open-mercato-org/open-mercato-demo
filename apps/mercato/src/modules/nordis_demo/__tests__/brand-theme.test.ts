import { NORDIS_BRAND, nordisThemeCss, nordisThemeTokens } from '../lib/brandTheme'

describe('nordis brand theme', () => {
  it('sets the Nordis colours in light mode', () => {
    const tokens = nordisThemeTokens(false)
    expect(tokens['--primary']).toBe(NORDIS_BRAND.navy)
    expect(tokens['--ring']).toBe(NORDIS_BRAND.blue)
    expect(tokens['--font-sans']).toContain('Source Sans 3')
  })

  it('keeps the default dark palette and only swaps font and radius', () => {
    const tokens = nordisThemeTokens(true)
    expect(tokens['--primary']).toBeUndefined()
    expect(tokens['--radius']).toBe('0.25rem')
  })
})

describe('nordis brand stylesheet', () => {
  it('chamfers primary buttons only under the theme attribute', () => {
    const css = nordisThemeCss()
    expect(css).toContain('[data-slot="button"].bg-primary:focus-visible { clip-path: none;')
    expect(css.split('\n').every((rule) => rule.startsWith('html[data-nordis-theme="on"]'))).toBe(true)
  })
})
