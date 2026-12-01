import {
  callBookedPayloadSchema,
  dealWonPayloadSchema,
  leadFromCallSchema,
  projectCreateSchema,
  templateCreateSchema,
} from '../data/validators'
import { parseScopedPayload } from '../lib/subscriberPayload'
import { parsePipelineConfig, pipelineConfigName } from '../lib/pipelineConfig'

const TENANT_ID = '88888888-8888-4888-8888-888888888888'
const ORG_ID = '99999999-9999-4999-8999-999999999999'
const OTHER_ORG_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const UUID = '33333333-3333-4333-8333-333333333333'

const callBooked = {
  prospectId: UUID,
  personId: UUID,
  companyId: UUID,
  ownerUserId: UUID,
  touchId: UUID,
  tenantId: TENANT_ID,
  organizationId: ORG_ID,
}

describe('outreach.call.booked payload', () => {
  it('accepts the documented payload', () => {
    expect(callBookedPayloadSchema.safeParse(callBooked).success).toBe(true)
  })

  it('accepts a call without company, owner or touch', () => {
    expect(callBookedPayloadSchema.safeParse({ ...callBooked, companyId: null, ownerUserId: undefined, touchId: null }).success).toBe(true)
  })

  it('rejects missing person, missing prospect and non-uuid ids', () => {
    expect(callBookedPayloadSchema.safeParse({ ...callBooked, personId: undefined }).success).toBe(false)
    expect(callBookedPayloadSchema.safeParse({ ...callBooked, prospectId: undefined }).success).toBe(false)
    expect(callBookedPayloadSchema.safeParse({ ...callBooked, touchId: 'touch-1' }).success).toBe(false)
  })

  it('takes the scope from the trusted event context and rejects a mismatching payload scope', () => {
    const { tenantId: _tenant, organizationId: _org, ...unscoped } = callBooked
    const fromContext = parseScopedPayload(callBookedPayloadSchema, unscoped, { tenantId: TENANT_ID, organizationId: ORG_ID })
    expect(fromContext).toEqual({ ok: true, value: callBooked })
    const mismatch = parseScopedPayload(callBookedPayloadSchema, callBooked, { tenantId: TENANT_ID, organizationId: OTHER_ORG_ID })
    expect(mismatch).toEqual({ ok: false, reason: 'scope_mismatch' })
    const invalid = parseScopedPayload(callBookedPayloadSchema, null, {})
    expect(invalid.ok).toBe(false)
  })

  it('validates the manual lead route body', () => {
    expect(leadFromCallSchema.safeParse({ personId: UUID }).success).toBe(true)
    expect(leadFromCallSchema.safeParse({ prospectId: UUID }).success).toBe(false)
  })
})

describe('customers.deal.won payload', () => {
  it('accepts the payload emitted by the customers deal update command', () => {
    const parsed = dealWonPayloadSchema.safeParse({
      id: UUID,
      tenantId: TENANT_ID,
      organizationId: ORG_ID,
      ownerUserId: null,
      title: 'Deal',
      valueAmount: null,
      valueCurrency: null,
    })
    expect(parsed.success).toBe(true)
  })

  it('rejects a payload without a deal id', () => {
    expect(dealWonPayloadSchema.safeParse({ tenantId: TENANT_ID, organizationId: ORG_ID }).success).toBe(false)
  })
})

describe('write validators refuse instead of truncating', () => {
  it('rejects project names over 200 characters and invalid dates', () => {
    expect(projectCreateSchema.safeParse({ name: 'x'.repeat(201) }).success).toBe(false)
    expect(projectCreateSchema.safeParse({ name: 'ok', startDate: '2026-13-45' }).success).toBe(false)
    expect(projectCreateSchema.safeParse({ name: 'ok', description: 'd'.repeat(2001) }).success).toBe(false)
    expect(projectCreateSchema.safeParse({ name: 'ok', startDate: '2026-12-01' }).success).toBe(true)
  })

  it('limits templates to 1..20 items', () => {
    const item = { title: 'Step', offsetDays: 7, sequence: 1 }
    expect(templateCreateSchema.safeParse({ name: 'T', items: [] }).success).toBe(false)
    expect(templateCreateSchema.safeParse({ name: 'T', items: Array.from({ length: 21 }, () => item) }).success).toBe(false)
    expect(templateCreateSchema.safeParse({ name: 'T', items: Array.from({ length: 20 }, () => item) }).success).toBe(true)
    expect(templateCreateSchema.safeParse({ name: 'T', items: [{ ...item, offsetDays: -1 }] }).success).toBe(false)
  })
})

describe('pipeline config', () => {
  it('stores one config per organization and ignores malformed values', () => {
    expect(pipelineConfigName(ORG_ID)).toBe(`bizdev_pipeline:${ORG_ID}`)
    expect(parsePipelineConfig({ pipelineId: UUID, leadStageId: UUID })).toEqual({ pipelineId: UUID, leadStageId: UUID })
    expect(parsePipelineConfig({ pipelineId: 'x' })).toBeNull()
    expect(parsePipelineConfig(null)).toBeNull()
  })
})
