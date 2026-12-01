export const metadata = {
  requireAuth: true,
  requireFeatures: ['delivery_projects.templates.manage'],
  pageTitle: 'Edit milestone template',
  pageTitleKey: 'delivery_projects.templates.edit.pageTitle',
  navHidden: true,
  breadcrumb: [
    { label: 'Milestone templates', labelKey: 'delivery_projects.templates.title', href: '/backend/delivery-projects/templates' },
    { label: 'Edit milestone template', labelKey: 'delivery_projects.templates.edit.pageTitle' },
  ],
}
