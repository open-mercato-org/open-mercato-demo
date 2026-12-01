export const metadata = {
  requireAuth: true,
  requireFeatures: ['outreach.view'],
  pageTitle: 'Outreach',
  pageTitleKey: 'outreach.page.title',
  navHidden: true,
  breadcrumb: [
    { label: 'Work list', labelKey: 'outreach.page.workList', href: '/backend/prospects/work-list' },
    { label: 'Outreach', labelKey: 'outreach.page.title' },
  ],
}
