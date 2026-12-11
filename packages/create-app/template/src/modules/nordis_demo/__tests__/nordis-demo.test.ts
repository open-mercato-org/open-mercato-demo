import { NORDIS_RESET_TABLES, buildResetStatement } from '../lib/resetTables'
import { NORDIS_CLAIM_FIXTURES, findNordisWeather, getNordisClaimFixture, buildEmailPreview } from '../lib/fixtures'
import { deriveInboxStatus } from '../lib/inbox'
import { buildFreeFormExternalRef, resolveInboundMessage } from '../lib/inbound'
import { resolveNordisDemoPasswords, NordisDemoPasswordsMissingError } from '../lib/env'
import { buildInvoiceLineAmounts } from '../lib/seedData'
import { NORDIS_INVOICES } from '../seed/invoices'
import { NORDIS_LOTS } from '../seed/lots'
import { NORDIS_CUSTOMERS } from '../seed/customers'
import { findNordisProduct } from '../seed/products'
import { NORDIS_FIXTURE_IDS } from '../data/validators'
import { NORDIS_DEMO_USERS } from '../lib/constants'

describe('nordis_demo reset tables', () => {
  it('lists unique, safe table names', () => {
    expect(new Set(NORDIS_RESET_TABLES).size).toBe(NORDIS_RESET_TABLES.length)
    for (const table of NORDIS_RESET_TABLES) expect(table).toMatch(/^[a-z][a-z0-9_]*$/)
  })

  it('never touches structural tables', () => {
    for (const table of ['tenants', 'organizations', 'users', 'roles', 'role_acls', 'module_configs', 'dictionaries', 'custom_field_defs']) {
      expect(NORDIS_RESET_TABLES).not.toContain(table)
    }
  })

  it('always scopes deletes by tenant_id with a bound parameter', () => {
    expect(buildResetStatement('warranty_claims')).toBe('delete from "warranty_claims" where tenant_id = ?')
    expect(() => buildResetStatement('warranty_claims; drop table users')).toThrow()
  })

  it('deletes claim children before claims', () => {
    expect(NORDIS_RESET_TABLES.indexOf('warranty_claim_lines')).toBeLessThan(NORDIS_RESET_TABLES.indexOf('warranty_claims'))
  })
})

describe('nordis_demo fixtures', () => {
  it('ships every fixture id', () => {
    expect(NORDIS_CLAIM_FIXTURES.map((fixture) => fixture.id).sort()).toEqual([...NORDIS_FIXTURE_IDS].sort())
  })

  it('keeps fixtures consistent with seeded customers, invoices, lots and weather', () => {
    for (const fixture of NORDIS_CLAIM_FIXTURES) {
      const customer = NORDIS_CUSTOMERS.find((entry) => entry.key === fixture.customerKey)
      expect(customer).toBeDefined()
      const invoice = NORDIS_INVOICES.find((entry) => entry.invoiceNumber === fixture.product.invoiceNumber)
      expect(invoice?.customerKey).toBe(fixture.customerKey)
      const line = invoice?.lines.find((entry) => entry.sku === fixture.product.sku)
      expect(line?.lotNumber).toBe(fixture.product.lotNumber)
      expect(NORDIS_LOTS.some((lot) => lot.lotNumber === fixture.product.lotNumber)).toBe(true)
      const weather = findNordisWeather(fixture.expected.installationCity, fixture.expected.installationDate)
      expect(weather?.tempC).toBe(fixture.expected.ambientTempC)
    }
  })

  it('encodes the scripted weather per act', () => {
    expect(getNordisClaimFixture('PT-1').expected.ambientTempC).toBe(-6)
    expect(getNordisClaimFixture('PT-1').product).toMatchObject({ invoiceNumber: 'FV/PT/2611/0193', lotNumber: 'L2611-0312' })
    expect(getNordisClaimFixture('RO-1').expected.ambientTempC).toBe(14)
    expect(getNordisClaimFixture('PL-2').expected.ambientTempC).toBe(12)
  })

  it('makes PL-1 exceed the 2000 EUR escalation threshold', () => {
    const fixture = getNordisClaimFixture('PL-1')
    const product = findNordisProduct(fixture.product.sku)
    expect(product).not.toBeNull()
    expect((product?.unitPriceNet ?? 0) * fixture.product.quantity).toBeGreaterThan(2000)
  })

  it('builds a single-line preview', () => {
    const preview = buildEmailPreview('Hello\n\nworld '.repeat(40), 50)
    expect(preview.length).toBeLessThanOrEqual(51)
    expect(preview).not.toContain('\n')
  })
})

describe('nordis_demo inbox status', () => {
  it('derives the inbox state from the claim', () => {
    expect(deriveInboxStatus(null, false)).toBe('not_sent')
    expect(deriveInboxStatus('submitted', false)).toBe('in_progress')
    expect(deriveInboxStatus('under_review', true)).toBe('waiting_for_me')
    expect(deriveInboxStatus('in_review', false, 'PAUSED', true)).toBe('waiting_for_person')
    expect(deriveInboxStatus('in_review', true, 'PAUSED', true)).toBe('waiting_for_me')
    expect(deriveInboxStatus('rejected', true)).toBe('closed')
    expect(deriveInboxStatus('resolved', false)).toBe('closed')
  })

  it('derives inbox status from the claim handling process when it exists', () => {
    expect(deriveInboxStatus('rejected', false, 'PAUSED')).toBe('in_progress')
    expect(deriveInboxStatus('rejected', true, 'PAUSED')).toBe('waiting_for_me')
    expect(deriveInboxStatus('rejected', false, 'COMPLETED')).toBe('closed')
    expect(deriveInboxStatus('submitted', false, null)).toBe('in_progress')
    expect(deriveInboxStatus('cancelled', false, 'RUNNING')).toBe('closed')
  })
})

describe('nordis_demo inbound email', () => {
  it('uses the fixture id as the idempotency key', () => {
    expect(resolveInboundMessage({ fixtureId: 'PT-1' }).externalRef).toBe('PT-1')
  })

  it('derives a stable reference for free-form emails', () => {
    const first = buildFreeFormExternalRef('A@Example.test', 'Subject', 'Body')
    expect(first).toMatch(/^email:[0-9a-f]{24}$/)
    expect(buildFreeFormExternalRef('a@example.test', 'Subject', 'Body')).toBe(first)
    expect(buildFreeFormExternalRef('a@example.test', 'Subject', 'Other body')).not.toBe(first)
  })
})

describe('nordis_demo passwords', () => {
  it('reads every password from the environment', () => {
    const env = Object.fromEntries(NORDIS_DEMO_USERS.map((user, index) => [user.passwordEnv, `value-${index}`]))
    const passwords = resolveNordisDemoPasswords(env)
    expect(passwords.size).toBe(NORDIS_DEMO_USERS.length)
  })

  it('reports every missing variable', () => {
    try {
      resolveNordisDemoPasswords({})
      throw new Error('expected failure')
    } catch (error) {
      expect(error).toBeInstanceOf(NordisDemoPasswordsMissingError)
      expect((error as NordisDemoPasswordsMissingError).missing).toEqual(NORDIS_DEMO_USERS.map((user) => user.passwordEnv))
    }
  })
})

describe('nordis_demo invoice amounts', () => {
  it('computes net, tax and gross per line', () => {
    const invoice = NORDIS_INVOICES.find((entry) => entry.invoiceNumber === 'FV/PT/2611/0193')
    if (!invoice) throw new Error('missing invoice')
    const lines = buildInvoiceLineAmounts(invoice, 23)
    expect(lines).toHaveLength(invoice.lines.length)
    for (const line of lines) {
      expect(line.totalNet).toBeCloseTo(line.unitPriceNet * line.quantity, 2)
      expect(line.totalGross).toBeCloseTo(line.totalNet + line.taxAmount, 2)
      expect(line.taxAmount).toBeCloseTo(line.totalNet * 0.23, 2)
    }
  })
})
