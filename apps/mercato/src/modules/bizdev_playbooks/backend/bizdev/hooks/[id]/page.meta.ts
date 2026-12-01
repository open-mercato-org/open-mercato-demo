export const metadata = {
  requireAuth: true,
  requireFeatures: ['bizdev_playbooks.hooks.view'],
  pageTitle: 'Hook',
  pageTitleKey: 'bizdev_playbooks.hooks.edit.title',
  pageGroup: 'BizDev',
  pageGroupKey: 'bizdev_playbooks.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Hook library', labelKey: 'bizdev_playbooks.nav.hooks', href: '/backend/bizdev/hooks' },
    { label: 'Hook', labelKey: 'bizdev_playbooks.hooks.edit.title' },
  ],
}
