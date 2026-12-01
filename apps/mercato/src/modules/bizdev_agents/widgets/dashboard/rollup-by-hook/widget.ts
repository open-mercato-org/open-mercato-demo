import { lazyDashboardWidget, type DashboardWidgetModule } from '@open-mercato/shared/modules/dashboard/widgets'

const RollupByHook = lazyDashboardWidget(() => import('./widget.client'))

const widget: DashboardWidgetModule<Record<string, never>> = {
  metadata: {
    id: 'bizdev_agents.dashboard.rollup-by-hook',
    title: 'BizDev pipeline by hook',
    description: 'Drafts, approvals, replies and calls booked per hook.',
    features: ['dashboards.view', 'bizdev_agents.rollup.view'],
    defaultSize: 'md',
    defaultEnabled: true,
    defaultSettings: {},
    tags: ['bizdev', 'pipeline'],
    category: 'bizdev',
    icon: 'anchor',
    supportsRefresh: true,
  },
  Widget: RollupByHook,
}

export default widget
