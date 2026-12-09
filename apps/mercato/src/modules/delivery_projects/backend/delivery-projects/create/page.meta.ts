export const metadata = {
  requireAuth: true,
  requireFeatures: ['delivery_projects.manage'],
  pageTitle: 'New delivery project',
  pageTitleKey: 'delivery_projects.form.create.title',
  navHidden: true,
  breadcrumb: [
    { label: 'Delivery projects', labelKey: 'delivery_projects.nav.title', href: '/backend/delivery-projects' },
    { label: 'New delivery project', labelKey: 'delivery_projects.form.create.title' },
  ],
}
