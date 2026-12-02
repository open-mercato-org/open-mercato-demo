export const metadata = {
  requireAuth: true,
  requireFeatures: ['legal_review.cases.manage'],
  pageTitle: 'New legal case',
  pageTitleKey: 'legal_review.cases.create.title',
  pageGroup: 'Documents',
  pageGroupKey: 'documents.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Legal cases', labelKey: 'legal_review.cases.nav.title', href: '/backend/legal_review/cases' },
    { label: 'New case', labelKey: 'legal_review.cases.create.title' },
  ],
}
