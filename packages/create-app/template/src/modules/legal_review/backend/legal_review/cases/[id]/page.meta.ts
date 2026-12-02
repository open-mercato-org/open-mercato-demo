export const metadata = {
  requireAuth: true,
  requireFeatures: ['legal_review.cases.view'],
  pageTitle: 'Legal case',
  pageTitleKey: 'legal_review.cases.detail.title',
  pageGroup: 'Documents',
  pageGroupKey: 'documents.nav.group',
  navHidden: true,
  breadcrumb: [
    { label: 'Legal cases', labelKey: 'legal_review.cases.nav.title', href: '/backend/legal_review/cases' },
    { label: 'Case', labelKey: 'legal_review.cases.detail.title' },
  ],
}
