import { lazyDashboardWidget, type DashboardWidgetModule } from '@open-mercato/shared/modules/dashboard/widgets'

const RollupByStrategy = lazyDashboardWidget(() => import('./widget.client'))

const widget: DashboardWidgetModule<Record<string, never>> = {
  metadata: {
    id: 'bizdev_agents.dashboard.rollup-by-strategy',
    title: 'BizDev pipeline by strategy',
    description: 'Prospects per band and the strategy version in use.',
    features: ['dashboards.view', 'bizdev_agents.rollup.view'],
    defaultSize: 'md',
    defaultEnabled: true,
    defaultSettings: {},
    tags: ['bizdev', 'pipeline'],
    category: 'bizdev',
    icon: 'target',
    supportsRefresh: true,
  },
  Widget: RollupByStrategy,
}

export default widget
