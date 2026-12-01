import { buildPersonIndex, matchConnection, nameCompanyKey, normalizeProfileUrl, profileUrlKey } from '../lib/connectionMatcher'

const people = [
  { personId: 'person-url', fullName: 'Jana Kowalski', companyNames: ['Nordwind Logistik GmbH'], profileUrl: 'https://www.linkedin.com/in/jana-kowalski/' },
  { personId: 'person-name', fullName: 'Tobias Brenner', companyNames: ['Alpenfracht AG'], profileUrl: null },
  { personId: 'person-other', fullName: 'Jana Kowalski', companyNames: ['Other Company'], profileUrl: null },
]

describe('connection matcher', () => {
  const index = buildPersonIndex(people)

  it('normalises profile URLs', () => {
    expect(normalizeProfileUrl('https://de.linkedin.com/in/Jana-Kowalski/?trk=abc')).toBe('linkedin.com/in/jana-kowalski')
    expect(normalizeProfileUrl('HTTP://WWW.LINKEDIN.COM/in/jana-kowalski')).toBe('linkedin.com/in/jana-kowalski')
    expect(profileUrlKey('https://linkedin.com/in/jana-kowalski')).toBe(profileUrlKey('https://www.linkedin.com/in/jana-kowalski/'))
  })

  it('matches by profile URL first', () => {
    expect(
      matchConnection({ fullName: 'J. K.', companyName: 'Unknown', profileUrl: 'https://linkedin.com/in/jana-kowalski' }, index),
    ).toEqual({ personId: 'person-url', matchedBy: 'profile_url' })
  })

  it('falls back to normalised full name + company', () => {
    expect(matchConnection({ fullName: '  tobias  BRENNER ', companyName: 'Alpenfracht AG', profileUrl: null }, index)).toEqual({
      personId: 'person-name',
      matchedBy: 'name_company',
    })
    expect(matchConnection({ fullName: 'Jana Kowalski', companyName: 'Other Company', profileUrl: 'https://linkedin.com/in/someone-else' }, index)).toEqual({
      personId: 'person-other',
      matchedBy: 'name_company',
    })
  })

  it('does not match a name at a different company', () => {
    expect(matchConnection({ fullName: 'Tobias Brenner', companyName: 'Different AG', profileUrl: null }, index)).toBeNull()
  })

  it('needs both name and company for the name key', () => {
    expect(nameCompanyKey('Tobias Brenner', null)).toBeNull()
    expect(nameCompanyKey('', 'Alpenfracht AG')).toBeNull()
    expect(nameCompanyKey('Zoë Müller', 'Ä AG')).toBe(nameCompanyKey('zoe muller', 'a ag'))
  })
})
