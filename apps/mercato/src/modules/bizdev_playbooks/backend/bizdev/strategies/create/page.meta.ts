export const metadata = {
  requireAuth: true,
  requireFeatures: ['bizdev_playbooks.strategies.manage'],
  pageTitle: 'New strategy',
  pageTitleKey: 'bizdev_playbooks.strategies.create.title',
  pageGroup: 'BizDev',
  pageGroupKey: 'bizdev_playbooks.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Strategies', labelKey: 'bizdev_playbooks.nav.strategies', href: '/backend/bizdev/strategies' },
    { label: 'New strategy', labelKey: 'bizdev_playbooks.strategies.create.title' },
  ],
}
