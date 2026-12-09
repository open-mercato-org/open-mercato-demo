import type { SelenaOrgKey } from '../lib/constants'

export type SelenaLotSeed = {
  lotNumber: string
  sku: string
  manufacturedAt: string
  expiresAt: string
  note: string
  balances: ReadonlyArray<{ orgKey: SelenaOrgKey; quantity: number }>
}

export const SELENA_LOTS: readonly SelenaLotSeed[] = [
  {
    lotNumber: 'L2611-0457',
    sku: 'FOAM-PRO65-S',
    manufacturedAt: '2026-11-04',
    expiresAt: '2028-02-04',
    note: 'act_3_problem_lot',
    balances: [
      { orgKey: 'pl', quantity: 480 },
      { orgKey: 'iberia', quantity: 240 },
      { orgKey: 'ro', quantity: 360 },
    ],
  },
  {
    lotNumber: 'L2611-0312',
    sku: 'FOAM-PRO65-S',
    manufacturedAt: '2026-11-03',
    expiresAt: '2028-02-03',
    note: 'act_1_lot',
    balances: [
      { orgKey: 'iberia', quantity: 600 },
      { orgKey: 'pl', quantity: 120 },
    ],
  },
  {
    lotNumber: 'L2610-0988',
    sku: 'FOAM-PRO65-W',
    manufacturedAt: '2026-10-15',
    expiresAt: '2027-10-15',
    note: 'background',
    balances: [
      { orgKey: 'pl', quantity: 720 },
      { orgKey: 'ro', quantity: 300 },
    ],
  },
  {
    lotNumber: 'L2611-0501',
    sku: 'SIL-SAN-1',
    manufacturedAt: '2026-11-06',
    expiresAt: '2028-05-06',
    note: 'background',
    balances: [
      { orgKey: 'pl', quantity: 400 },
      { orgKey: 'iberia', quantity: 200 },
    ],
  },
  {
    lotNumber: 'L2610-0733',
    sku: 'FOAM-STD-S',
    manufacturedAt: '2026-10-09',
    expiresAt: '2027-10-09',
    note: 'act_2_lot',
    balances: [
      { orgKey: 'pl', quantity: 1440 },
    ],
  },
]
