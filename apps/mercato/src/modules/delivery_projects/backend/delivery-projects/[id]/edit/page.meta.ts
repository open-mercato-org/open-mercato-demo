export const metadata = {
  requireAuth: true,
  requireFeatures: ['delivery_projects.manage'],
  pageTitle: 'Edit delivery project',
  pageTitleKey: 'delivery_projects.form.edit.pageTitle',
  navHidden: true,
  breadcrumb: [
    { label: 'Delivery projects', labelKey: 'delivery_projects.nav.title', href: '/backend/delivery-projects' },
    { label: 'Edit delivery project', labelKey: 'delivery_projects.form.edit.pageTitle' },
  ],
}
