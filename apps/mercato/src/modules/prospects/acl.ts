export const features = [
  { id: 'prospects.view', title: 'View prospects, facts, seats and the work list', module: 'prospects' },
  { id: 'prospects.companies.manage', title: 'Add companies to a strategy', module: 'prospects', dependsOn: ['prospects.view'] },
  { id: 'prospects.import', title: 'Import companies from CSV', module: 'prospects', dependsOn: ['prospects.companies.manage'] },
  { id: 'prospects.facts.manage', title: 'Record company facts', module: 'prospects', dependsOn: ['prospects.view'] },
  { id: 'prospects.facts.confirm', title: 'Confirm or reject likely facts', module: 'prospects', dependsOn: ['prospects.view'] },
  { id: 'prospects.seats.manage', title: 'Set and promote seats', module: 'prospects', dependsOn: ['prospects.view'] },
  { id: 'prospects.connections.import', title: 'Import and edit own team connections', module: 'prospects', dependsOn: ['prospects.view'] },
  { id: 'prospects.warmth.set', title: 'Set the warmth ladder', module: 'prospects', dependsOn: ['prospects.view'] },
  { id: 'prospects.ownership.take_over', title: 'Take over a prospect with a warmer relationship', module: 'prospects', dependsOn: ['prospects.view'] },
  { id: 'prospects.ownership.reassign', title: 'Reassign any prospect owner', module: 'prospects', dependsOn: ['prospects.view'] },
  { id: 'prospects.ownership.delegate', title: 'Delegate outreach to an operator', module: 'prospects', dependsOn: ['prospects.view'] },
]

export default features
