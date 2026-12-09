export const metadata = {
  requireAuth: true,
  requireFeatures: ['prospects.view'],
  pageTitle: 'Target company',
  pageTitleKey: 'prospects.companyDetail.title',
  pageGroup: 'BizDev',
  pageGroupKey: 'bizdev_playbooks.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Target companies', labelKey: 'prospects.nav.companies', href: '/backend/prospects/companies' },
  ],
}
