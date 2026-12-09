export const metadata = {
  requireAuth: true,
  requireFeatures: ['bizdev_agents.history.view', 'prospects.view'],
  pageTitle: 'Cockpit',
  pageTitleKey: 'bizdev_agents.cockpit.nav.title',
  pageGroup: 'BizDev',
  pageGroupKey: 'bizdev_playbooks.nav.group',
  pageOrder: 90,
  icon: 'gauge',
  breadcrumb: [{ label: 'Cockpit', labelKey: 'bizdev_agents.cockpit.nav.title' }],
}
