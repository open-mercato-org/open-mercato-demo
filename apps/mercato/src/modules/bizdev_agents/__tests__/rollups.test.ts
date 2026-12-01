import { rollupByHook, rollupByOwner, rollupByStrategy, type RollupData } from '../lib/rollups'

const data: RollupData = {
  prospects: [
    { id: 'p1', ownerUserId: 'alex', strategyId: 's1', band: 'hot', customerCompanyId: 'c1' },
    { id: 'p2', ownerUserId: 'alex', strategyId: 's1', band: 'warm', customerCompanyId: 'c2' },
    { id: 'p3', ownerUserId: 'sam', strategyId: 's2', band: null, customerCompanyId: 'c3' },
  ],
  drafts: [
    { id: 'd1', prospectId: 'p1', hookId: 'h1', hookTitle: 'Dispatch', status: 'sent', approvedAt: new Date() },
    { id: 'd2', prospectId: 'p2', hookId: 'h1', hookTitle: 'Dispatch', status: 'pending_approval', approvedAt: null },
    { id: 'd3', prospectId: 'p3', hookId: 'h2', hookTitle: 'Customs', status: 'approved', approvedAt: new Date() },
  ],
  touches: [
    { prospectId: 'p1', draftId: 'd1', outcome: 'call_booked' },
    { prospectId: 'p3', draftId: 'd3', outcome: 'replied' },
  ],
  projects: [{ customerCompanyId: 'c1' }],
}

describe('manager roll-ups', () => {
  it('rolls up by owner', () => {
    const rows = rollupByOwner(data)
    const alex = rows.find((row) => row.ownerUserId === 'alex')
    expect(alex).toEqual(expect.objectContaining({ bands: { hot: 1, warm: 1, nurture: 0, unscored: 0 }, draftsPending: 1, draftsSent: 1, callsBooked: 1 }))
    expect(rows.find((row) => row.ownerUserId === 'sam')).toEqual(expect.objectContaining({ draftsApproved: 1, callsBooked: 0 }))
  })

  it('rolls up by strategy with projects', () => {
    const rows = rollupByStrategy(data)
    expect(rows.find((row) => row.strategyId === 's1')).toEqual(expect.objectContaining({ prospects: 2, projects: 1 }))
    expect(rows.find((row) => row.strategyId === 's2')?.bands.unscored).toBe(1)
  })

  it('rolls up by hook', () => {
    const rows = rollupByHook(data)
    expect(rows.find((row) => row.hookId === 'h1')).toEqual({ hookId: 'h1', hookTitle: 'Dispatch', drafts: 2, approved: 1, replies: 1, callsBooked: 1 })
    expect(rows.find((row) => row.hookId === 'h2')).toEqual(expect.objectContaining({ approved: 1, replies: 1, callsBooked: 0 }))
  })
})
