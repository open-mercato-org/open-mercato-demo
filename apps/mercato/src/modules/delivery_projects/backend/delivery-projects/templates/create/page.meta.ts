export const metadata = {
  requireAuth: true,
  requireFeatures: ['delivery_projects.templates.manage'],
  pageTitle: 'New milestone template',
  pageTitleKey: 'delivery_projects.templates.create.title',
  navHidden: true,
  breadcrumb: [
    { label: 'Milestone templates', labelKey: 'delivery_projects.templates.title', href: '/backend/delivery-projects/templates' },
    { label: 'New milestone template', labelKey: 'delivery_projects.templates.create.title' },
  ],
}
