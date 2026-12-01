export const features = [
  { id: 'bizdev_playbooks.strategies.view', title: 'View BizDev strategies', module: 'bizdev_playbooks' },
  {
    id: 'bizdev_playbooks.strategies.manage',
    title: 'Manage BizDev strategies and draft versions',
    module: 'bizdev_playbooks',
    dependsOn: ['bizdev_playbooks.strategies.view'],
  },
  {
    id: 'bizdev_playbooks.strategies.publish',
    title: 'Publish BizDev strategy versions',
    module: 'bizdev_playbooks',
    dependsOn: ['bizdev_playbooks.strategies.view'],
  },
  { id: 'bizdev_playbooks.hooks.view', title: 'View the BizDev hook library', module: 'bizdev_playbooks' },
  {
    id: 'bizdev_playbooks.hooks.manage',
    title: 'Manage BizDev hooks',
    module: 'bizdev_playbooks',
    dependsOn: ['bizdev_playbooks.hooks.view'],
  },
  {
    id: 'bizdev_playbooks.hooks.publish',
    title: 'Publish, retire and unpublish BizDev hooks',
    module: 'bizdev_playbooks',
    dependsOn: ['bizdev_playbooks.hooks.view'],
  },
]

export default features
