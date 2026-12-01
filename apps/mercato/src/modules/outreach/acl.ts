export const features = [
  { id: 'outreach.view', title: 'View outreach drafts and touches', module: 'outreach' },
  { id: 'outreach.drafts.create', title: 'Create outreach drafts', module: 'outreach', dependsOn: ['outreach.view'] },
  { id: 'outreach.drafts.manage', title: 'Edit and discard outreach drafts', module: 'outreach', dependsOn: ['outreach.view'] },
  { id: 'outreach.drafts.approve', title: 'Approve outreach drafts (owner or operator only)', module: 'outreach', dependsOn: ['outreach.view'] },
  { id: 'outreach.touches.log', title: 'Log touches and their outcomes', module: 'outreach', dependsOn: ['outreach.view'] },
  { id: 'outreach.prospects.resume', title: 'Resume outreach for an on-hold prospect', module: 'outreach', dependsOn: ['outreach.view'] },
]

export default features
