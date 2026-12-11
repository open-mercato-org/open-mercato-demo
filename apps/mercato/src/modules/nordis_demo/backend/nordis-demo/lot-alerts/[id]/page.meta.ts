export const metadata = {
  requireAuth: true,
  requireFeatures: ['nordis_demo.view'],
  pageTitle: 'Lot quality alert',
  pageTitleKey: 'nordis_demo.lotAlert.title',
  pageGroup: 'Nordis demo',
  pageGroupKey: 'nordis_demo.nav.group',
  pageOrder: 30031,
  icon: 'triangle-alert',
  navHidden: true,
  breadcrumb: [
    { label: 'Lot quality alerts', labelKey: 'nordis_demo.lotAlerts.title', href: '/backend/nordis-demo/lot-alerts' },
    { label: 'Lot quality alert', labelKey: 'nordis_demo.lotAlert.title' },
  ],
}

export default metadata
