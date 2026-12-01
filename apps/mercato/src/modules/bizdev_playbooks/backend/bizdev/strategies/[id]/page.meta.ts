export const metadata = {
  requireAuth: true,
  requireFeatures: ['bizdev_playbooks.strategies.view'],
  pageTitle: 'Strategy',
  pageTitleKey: 'bizdev_playbooks.strategies.detailTitle',
  pageGroup: 'BizDev',
  pageGroupKey: 'bizdev_playbooks.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Strategies', labelKey: 'bizdev_playbooks.nav.strategies', href: '/backend/bizdev/strategies' },
    { label: 'Strategy', labelKey: 'bizdev_playbooks.strategies.detailTitle' },
  ],
}
