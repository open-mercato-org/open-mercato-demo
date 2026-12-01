import { detachDeletedPerson, parseCrmDeleted } from '../lib/crmDeleted'

const TENANT = '11111111-1111-4111-8111-111111111111'
const ORG = '22222222-2222-4222-8222-222222222222'
const PERSON = '33333333-3333-4333-8333-333333333333'

describe('CRM deletion subscribers', () => {
  it('parses scoped deletion payloads and rejects foreign scopes', () => {
    const ctx = { resolve: jest.fn(), tenantId: TENANT, organizationId: ORG }
    expect(parseCrmDeleted({ id: PERSON, tenantId: TENANT, organizationId: ORG }, ctx)).toEqual({
      id: PERSON,
      scope: { tenantId: TENANT, organizationId: ORG },
    })
    expect(parseCrmDeleted({ id: PERSON, tenantId: TENANT, organizationId: PERSON }, ctx)).toBeNull()
    expect(parseCrmDeleted({ tenantId: TENANT, organizationId: ORG }, ctx)).toBeNull()
  })

  it('detaches the prospects of a deleted person through the undoable command', async () => {
    const execute = jest.fn(async () => ({ result: {}, logEntry: null }))
    const resolve = jest.fn((name: string) => (name === 'commandBus' ? { execute } : null)) as unknown as <T>(name: string) => T
    await detachDeletedPerson({ id: PERSON, tenantId: TENANT, organizationId: ORG }, { resolve })
    expect(execute).toHaveBeenCalledWith(
      'prospects.person.detach',
      expect.objectContaining({ input: { tenantId: TENANT, organizationId: ORG, customerPersonId: PERSON } }),
    )
  })
})
