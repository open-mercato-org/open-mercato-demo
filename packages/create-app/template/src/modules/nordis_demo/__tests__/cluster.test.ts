import type { EntityManager } from '@mikro-orm/postgresql'
import { decideClusterAction, detectLotCluster, isExcludedFromCluster, type ClusterClaim } from '../lib/cluster'
import type { NordisLotAlertRecord } from '../data/validators'

jest.mock('@open-mercato/shared/lib/db/advisoryLock', () => {
  const tails = new Map<string, Promise<unknown>>()
  return {
    withAdvisoryXactLock: async <T,>(em: unknown, key: string, fn: (txEm: unknown) => Promise<T>): Promise<T> => {
      const previous = tails.get(key) ?? Promise.resolve()
      const run = previous.then(() => fn(em))
      tails.set(key, run.catch(() => undefined))
      return run
    },
  }
})

const addressesByCustomer = new Map<string, string>()

jest.mock('@open-mercato/shared/lib/encryption/find', () => ({
  findWithDecryption: async (_em: unknown, _entity: unknown, where: { entity: { $in: string[] } }) =>
    where.entity.$in.map((customerId) => ({ entity: { id: customerId }, country: addressesByCustomer.get(customerId) ?? null, isPrimary: true })),
}))

const NOW = new Date('2026-12-10T12:00:00Z')
const DAY = 24 * 60 * 60 * 1000
const LOT = 'L2611-0457'
const SETTINGS = { clusterMinClaims: 3, clusterWindowDays: 30, clusterMinCountries: 2 }

function claim(id: string, country: string | null, daysAgo = 1, overrides: Partial<ClusterClaim> = {}): ClusterClaim {
  return { claimId: id, lotNumber: LOT, createdAt: new Date(NOW.getTime() - daysAgo * DAY), country, status: 'in_review', rejectionReasonCode: null, ...overrides }
}

describe('nordis lot cluster rule', () => {
  it('needs the minimum number of claims', () => {
    expect(detectLotCluster([claim('a', 'RO'), claim('b', 'PL')], LOT, SETTINGS, NOW).hit).toBe(false)
    expect(detectLotCluster([claim('a', 'RO'), claim('b', 'PL'), claim('c', 'PT')], LOT, SETTINGS, NOW)).toMatchObject({
      hit: true,
      claimIds: ['a', 'b', 'c'],
      countries: ['PL', 'PT', 'RO'],
    })
  })

  it('counts only claims inside the window', () => {
    const claims = [claim('a', 'RO', 31), claim('b', 'PL', 2), claim('c', 'PT', 3)]
    expect(detectLotCluster(claims, LOT, SETTINGS, NOW).hit).toBe(false)
    expect(detectLotCluster(claims, LOT, { ...SETTINGS, clusterWindowDays: 40 }, NOW).hit).toBe(true)
  })

  it('needs claims from at least two countries', () => {
    expect(detectLotCluster([claim('a', 'PL'), claim('b', 'PL'), claim('c', 'PL')], LOT, SETTINGS, NOW).hit).toBe(false)
    expect(detectLotCluster([claim('a', 'PL'), claim('b', 'pl'), claim('c', 'RO')], LOT, SETTINGS, NOW).hit).toBe(true)
  })

  it('excludes rejected claims and application errors', () => {
    expect(isExcludedFromCluster({ status: 'rejected', rejectionReasonCode: null })).toBe(true)
    expect(isExcludedFromCluster({ status: 'closed', rejectionReasonCode: 'application_error' })).toBe(true)
    expect(isExcludedFromCluster({ status: 'in_review', rejectionReasonCode: null })).toBe(false)
    const claims = [claim('a', 'RO'), claim('b', 'PL'), claim('c', 'PT', 1, { status: 'rejected', rejectionReasonCode: 'application_error' })]
    expect(detectLotCluster(claims, LOT, SETTINGS, NOW).hit).toBe(false)
  })

  it('ignores claims on other lots and matches the lot case-insensitively', () => {
    const claims = [claim('a', 'RO'), claim('b', 'PL'), claim('c', 'PT', 1, { lotNumber: 'L2611-0312' })]
    expect(detectLotCluster(claims, LOT, SETTINGS, NOW).hit).toBe(false)
    expect(detectLotCluster([claim('a', 'RO'), claim('b', 'PL'), claim('c', 'PT')], ' l2611-0457 ', SETTINGS, NOW).hit).toBe(true)
  })
})

describe('nordis lot alert attach or create', () => {
  const cluster = detectLotCluster([claim('a', 'RO'), claim('b', 'PL'), claim('c', 'PT')], LOT, SETTINGS, NOW)
  const existing: NordisLotAlertRecord = {
    alertId: 'alert-1',
    lotNumber: LOT,
    status: 'active',
    claimIds: ['a', 'b', 'c'],
    countries: ['PL', 'PT', 'RO'],
    detectedAt: NOW.toISOString(),
    decidedAt: null,
    workflowInstanceId: null,
    decisions: null,
    decidedBy: null,
  }

  it('creates an alert when the threshold is reached and none exists', () => {
    const action = decideClusterAction({ cluster, existing: null, claimId: 'c', newAlertId: 'new', now: NOW })
    expect(action).toMatchObject({ kind: 'create', record: { alertId: 'new', status: 'active', claimIds: ['a', 'b', 'c'] } })
  })

  it('does nothing below the threshold', () => {
    const below = detectLotCluster([claim('a', 'RO'), claim('b', 'PL')], LOT, SETTINGS, NOW)
    expect(decideClusterAction({ cluster: below, existing: null, claimId: 'b', newAlertId: 'new', now: NOW })).toEqual({ kind: 'none', reason: 'below_threshold' })
  })

  it('attaches a new claim to the active alert instead of creating a second one', () => {
    const bigger = detectLotCluster([claim('a', 'RO'), claim('b', 'PL'), claim('c', 'PT'), claim('d', 'ES')], LOT, SETTINGS, NOW)
    const action = decideClusterAction({ cluster: bigger, existing, claimId: 'd', newAlertId: 'new', now: NOW })
    expect(action).toMatchObject({ kind: 'attach', record: { alertId: 'alert-1', claimIds: ['a', 'b', 'c', 'd'], countries: ['ES', 'PL', 'PT', 'RO'] } })
    expect(decideClusterAction({ cluster: bigger, existing, claimId: 'a', newAlertId: 'new', now: NOW })).toEqual({ kind: 'none', reason: 'already_attached' })
  })

  it('leaves a decided alert untouched', () => {
    const decided = { ...existing, status: 'decided' as const }
    expect(decideClusterAction({ cluster, existing: decided, claimId: 'c', newAlertId: 'new', now: NOW })).toEqual({ kind: 'none', reason: 'alert_decided' })
  })
})

describe('nordis lot alert concurrency guard', () => {
  const tenantId = '00000000-0000-4000-8000-000000000001'
  const organizationId = '00000000-0000-4000-8000-000000000002'
  const claimRows = [
    { id: 'aaaaaaaa-0000-4000-8000-000000000001', customer: 'cust-ro', country: 'RO' },
    { id: 'aaaaaaaa-0000-4000-8000-000000000002', customer: 'cust-pl', country: 'PL' },
    { id: 'aaaaaaaa-0000-4000-8000-000000000003', customer: 'cust-pt', country: 'PT' },
  ]

  function buildFakeEm(store: Map<string, string>, writes: string[]): EntityManager {
    const execute = async (sql: string, params: unknown[] = []): Promise<unknown> => {
      await new Promise((resolve) => setTimeout(resolve, 1))
      if (sql.startsWith('select distinct lot_number')) return [{ lot_number: LOT }]
      if (sql.includes('from warranty_claim_lines l')) {
        return claimRows.map((row) => ({
          id: row.id,
          organization_id: organizationId,
          customer_id: row.customer,
          status: 'in_review',
          rejection_reason_code: null,
          created_at: new Date(Date.now() - DAY),
          lot_number: LOT,
        }))
      }
      if (sql.startsWith('select value_json from module_configs')) {
        const value = store.get(String(params[1]))
        return value ? [{ value_json: value }] : []
      }
      if (sql.startsWith('insert into module_configs')) {
        store.set(String(params[2]), String(params[3]))
        writes.push(JSON.parse(String(params[3])).alertId)
        return { affectedRows: 1 }
      }
      throw new Error(`unexpected sql: ${sql}`)
    }
    const em = { getConnection: () => ({ execute }), fork: () => em }
    return em as unknown as EntityManager
  }

  it('creates exactly one alert when two claims are evaluated at the same time', async () => {
    for (const row of claimRows) addressesByCustomer.set(row.customer, row.country)
    const { evaluateLotClusterForClaim } = await import('../lib/lotAlerts')
    const store = new Map<string, string>()
    const writes: string[] = []
    const em = buildFakeEm(store, writes)
    const container = { resolve: () => { throw new Error('no config service') } }
    const [first, second] = await Promise.all([
      evaluateLotClusterForClaim({ em, container, tenantId, claimId: claimRows[2].id }),
      evaluateLotClusterForClaim({ em, container, tenantId, claimId: claimRows[1].id }),
    ])
    const kinds = [first[0].action.kind, second[0].action.kind].sort()
    expect(kinds).toEqual(['create', 'none'])
    expect(new Set(writes).size).toBe(1)
    expect(store.size).toBe(1)
  })
})
