export const metadata = {
  requireAuth: true,
  requireFeatures: ['delivery_projects.view'],
  pageTitle: 'Delivery project',
  pageTitleKey: 'delivery_projects.detail.entityLabel',
  navHidden: true,
  breadcrumb: [
    { label: 'Delivery projects', labelKey: 'delivery_projects.nav.title', href: '/backend/delivery-projects' },
    { label: 'Delivery project', labelKey: 'delivery_projects.detail.entityLabel' },
  ],
}
