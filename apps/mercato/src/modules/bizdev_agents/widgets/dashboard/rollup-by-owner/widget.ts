import { lazyDashboardWidget, type DashboardWidgetModule } from '@open-mercato/shared/modules/dashboard/widgets'

const RollupByOwner = lazyDashboardWidget(() => import('./widget.client'))

const widget: DashboardWidgetModule<Record<string, never>> = {
  metadata: {
    id: 'bizdev_agents.dashboard.rollup-by-owner',
    title: 'BizDev pipeline by owner',
    description: 'Bands, drafts pending, approved and sent, and calls booked per owner.',
    features: ['dashboards.view', 'bizdev_agents.rollup.view'],
    defaultSize: 'lg',
    defaultEnabled: true,
    defaultSettings: {},
    tags: ['bizdev', 'pipeline'],
    category: 'bizdev',
    icon: 'users',
    supportsRefresh: true,
  },
  Widget: RollupByOwner,
}

export default widget
