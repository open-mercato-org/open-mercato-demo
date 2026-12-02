export const metadata = {
  requireAuth: true,
  requireFeatures: ['legal_review.cases.manage'],
  pageTitle: 'Edit legal case',
  pageTitleKey: 'legal_review.cases.edit.title',
  pageGroup: 'Documents',
  pageGroupKey: 'documents.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Legal cases', labelKey: 'legal_review.cases.nav.title', href: '/backend/legal_review/cases' },
    { label: 'Edit', labelKey: 'legal_review.cases.edit.title' },
  ],
}
