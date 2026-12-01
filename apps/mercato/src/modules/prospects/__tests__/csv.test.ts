import { readFileSync } from 'node:fs'
import path from 'node:path'
import { parseCompanyCsv, parseConnectedOn, parseCsvRows, parseLinkedInConnectionsCsv } from '../lib/csv'

const HEADER = 'name,domain,website,industry,country,headcount,notes'

describe('csv row parser', () => {
  it('handles quotes, escaped quotes, CRLF and blank lines', () => {
    const rows = parseCsvRows('a,b\r\n"x, y","he said ""hi"""\r\n\r\nlast,row')
    expect(rows).toEqual([
      ['a', 'b'],
      ['x, y', 'he said "hi"'],
      ['last', 'row'],
    ])
  })

  it('detects semicolon-delimited files', () => {
    expect(parseCsvRows('a;b\n1;2')).toEqual([
      ['a', 'b'],
      ['1', '2'],
    ])
  })
})

describe('company csv preview', () => {
  it('flags a missing name and an over-long note without truncating', () => {
    const longNote = 'x'.repeat(2001)
    const result = parseCompanyCsv(
      [HEADER, 'Acme Freight,acme-freight.example,,logistics,DE,640,ok', ',missing.example,,,,,', `Long Note GmbH,long.example,,,,,${longNote}`].join('\n'),
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rows.map((row) => row.status)).toEqual(['new', 'invalid', 'invalid'])
    expect(result.rows[1].errors).toEqual({ name: 'prospects.import.errors.nameRequired' })
    expect(result.rows[2].errors).toEqual({ notes: 'prospects.import.errors.tooLong' })
    expect(result.rows[2].record).toBeNull()
    expect(result.rows[0].record).toMatchObject({ name: 'Acme Freight', domain: 'acme-freight.example', country: 'DE', headcount: 640 })
  })

  it('validates website, country, headcount and domain', () => {
    const result = parseCompanyCsv([HEADER, 'A,bad domain,ftp://a.example,,DEU,many,'].join('\n'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rows[0].status).toBe('invalid')
    expect(Object.keys(result.rows[0].errors ?? {}).sort()).toEqual(['country', 'domain', 'headcount', 'website'])
  })

  it('derives the domain from the website and flags duplicates in the file', () => {
    const result = parseCompanyCsv([HEADER, 'A,,https://www.dup.example/about,,,,', 'B,dup.example,,,,,'].join('\n'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rows[0].record?.domain).toBe('dup.example')
    expect(result.rows[1].errors).toEqual({ name: 'prospects.import.errors.duplicateInFile' })
  })

  it('refuses a file over the row limit', () => {
    const rows = [HEADER, ...Array.from({ length: 501 }, (_, index) => `Company ${index},c${index}.example,,,,,`)]
    const result = parseCompanyCsv(rows.join('\n'))
    expect(result).toEqual({ ok: false, error: 'too_many_rows', limit: 500, count: 501 })
  })

  it('accepts exactly 500 rows', () => {
    const rows = [HEADER, ...Array.from({ length: 500 }, (_, index) => `Company ${index},c${index}.example,,,,,`)]
    const result = parseCompanyCsv(rows.join('\n'))
    expect(result.ok).toBe(true)
  })

  it('requires a name column', () => {
    expect(parseCompanyCsv('domain\nacme.example')).toEqual({ ok: false, error: 'missing_name_column' })
    expect(parseCompanyCsv('')).toEqual({ ok: false, error: 'empty_file' })
  })

  it('parses the shipped example file', () => {
    const content = readFileSync(path.join(__dirname, '..', 'examples', 'companies.csv'), 'utf-8')
    const result = parseCompanyCsv(content)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rows).toHaveLength(3)
    expect(result.rows.every((row) => row.status === 'new')).toBe(true)
  })
})

describe('linkedin connections csv', () => {
  it('skips the notes preamble, ignores email and parses dates', () => {
    const content = readFileSync(path.join(__dirname, '..', 'examples', 'linkedin-connections.sample.csv'), 'utf-8')
    const result = parseLinkedInConnectionsCsv(content)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.records).toHaveLength(6)
    expect(result.records[0]).toEqual({
      fullName: 'Jana Kowalski',
      firstName: 'Jana',
      lastName: 'Kowalski',
      profileUrl: 'https://www.linkedin.com/in/jana-kowalski-sample',
      companyName: 'Nordwind Logistik GmbH',
      position: 'Chief Operating Officer',
      connectedOn: '2023-03-14',
    })
    expect(JSON.stringify(result.records)).not.toContain('@')
  })

  it('never keeps the email column', () => {
    const result = parseLinkedInConnectionsCsv(
      'First Name,Last Name,URL,Email Address,Company,Position,Connected On\nAda,Lovelace,,ada@example.com,Analytical Engines,CTO,01 Jan 2024',
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(Object.keys(result.records[0])).not.toContain('email')
    expect(JSON.stringify(result.records[0])).not.toContain('ada@example.com')
  })

  it('refuses over-long values per row', () => {
    const result = parseLinkedInConnectionsCsv(
      `First Name,Last Name,URL,Email Address,Company,Position,Connected On\nAda,Lovelace,,,${'c'.repeat(201)},CTO,`,
    )
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.records).toHaveLength(0)
    expect(result.skipped).toEqual([{ line: 2, errors: { company: 'prospects.import.errors.tooLong' } }])
  })

  it('refuses a file without the header and over the row limit', () => {
    expect(parseLinkedInConnectionsCsv('foo,bar\n1,2')).toEqual({ ok: false, error: 'missing_header' })
    const rows = ['First Name,Last Name', 'A,B', 'C,D']
    expect(parseLinkedInConnectionsCsv(rows.join('\n'), 1)).toEqual({ ok: false, error: 'too_many_rows', limit: 1, count: 2 })
  })

  it('parses Connected On formats', () => {
    expect(parseConnectedOn('05 Nov 2024')).toBe('2024-11-05')
    expect(parseConnectedOn('2024-11-05')).toBe('2024-11-05')
    expect(parseConnectedOn('yesterday')).toBeNull()
  })
})
