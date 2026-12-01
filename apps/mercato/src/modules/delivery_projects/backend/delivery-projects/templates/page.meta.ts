export const metadata = {
  requireAuth: true,
  requireFeatures: ['delivery_projects.templates.manage'],
  pageTitle: 'Milestone templates',
  pageTitleKey: 'delivery_projects.templates.title',
  pageGroup: 'BizDev',
  pageGroupKey: 'delivery_projects.nav.group',
  pageOrder: 141,
  icon: 'list-checks',
  breadcrumb: [
    { label: 'Delivery projects', labelKey: 'delivery_projects.nav.title', href: '/backend/delivery-projects' },
    { label: 'Milestone templates', labelKey: 'delivery_projects.templates.title' },
  ],
}
