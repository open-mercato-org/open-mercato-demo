const REGIONAL_INDICATOR_A = 0x1f1e6
const LETTER_A = 65

export function countryFlag(country: string): string {
  const code = country.trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(code)) return ''
  return String.fromCodePoint(...Array.from(code).map((char) => REGIONAL_INDICATOR_A + char.charCodeAt(0) - LETTER_A))
}
