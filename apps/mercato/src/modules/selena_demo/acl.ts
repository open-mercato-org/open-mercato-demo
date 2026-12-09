export const features = [
  { id: 'selena_demo.view', title: 'View the Selena demo pages', module: 'selena_demo' },
  {
    id: 'selena_demo.inbox.send',
    title: 'Send demo claim emails from the Selena demo inbox',
    module: 'selena_demo',
    dependsOn: ['selena_demo.view'],
  },
  {
    id: 'selena_demo.claims.process',
    title: 'Run the Selena claim-handling workflow steps (review, status change, customer reply)',
    module: 'selena_demo',
    dependsOn: ['selena_demo.view'],
  },
  {
    id: 'selena_demo.manage',
    title: 'Manage the Selena demo (seed, reset, settings)',
    module: 'selena_demo',
    dependsOn: ['selena_demo.view'],
  },
]

export default features
