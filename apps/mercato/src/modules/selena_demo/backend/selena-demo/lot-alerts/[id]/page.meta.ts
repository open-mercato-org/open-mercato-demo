export const metadata = {
  requireAuth: true,
  requireFeatures: ['selena_demo.view'],
  pageTitle: 'Lot quality alert',
  pageTitleKey: 'selena_demo.lotAlert.title',
  pageGroup: 'Selena demo',
  pageGroupKey: 'selena_demo.nav.group',
  pageOrder: 30031,
  icon: 'triangle-alert',
  navHidden: true,
  breadcrumb: [
    { label: 'Lot quality alerts', labelKey: 'selena_demo.lotAlerts.title', href: '/backend/selena-demo/lot-alerts' },
    { label: 'Lot quality alert', labelKey: 'selena_demo.lotAlert.title' },
  ],
}

export default metadata
