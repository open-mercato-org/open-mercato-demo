export const features = [
  { id: 'nordis_demo.view', title: 'View the Nordis demo pages', module: 'nordis_demo' },
  {
    id: 'nordis_demo.inbox.send',
    title: 'Send demo claim emails from the Nordis demo inbox',
    module: 'nordis_demo',
    dependsOn: ['nordis_demo.view'],
  },
  {
    id: 'nordis_demo.claims.process',
    title: 'Run the Nordis claim-handling workflow steps (review, status change, customer reply)',
    module: 'nordis_demo',
    dependsOn: ['nordis_demo.view'],
  },
  {
    id: 'nordis_demo.manage',
    title: 'Manage the Nordis demo (seed, reset, settings)',
    module: 'nordis_demo',
    dependsOn: ['nordis_demo.view'],
  },
]

export default features
