export const metadata = {
  requireAuth: true,
  requireFeatures: ['bizdev_playbooks.hooks.manage'],
  pageTitle: 'New hook',
  pageTitleKey: 'bizdev_playbooks.hooks.create.title',
  pageGroup: 'BizDev',
  pageGroupKey: 'bizdev_playbooks.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Hook library', labelKey: 'bizdev_playbooks.nav.hooks', href: '/backend/bizdev/hooks' },
    { label: 'New hook', labelKey: 'bizdev_playbooks.hooks.create.title' },
  ],
}
