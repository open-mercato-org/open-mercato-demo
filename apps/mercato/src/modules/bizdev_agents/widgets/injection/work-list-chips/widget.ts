import * as React from 'react'
import type { InjectionColumnWidget } from '@open-mercato/shared/modules/widgets/injection'
import { PipelineChipCell } from '../../../components/PipelineChipCell'

const widget: InjectionColumnWidget = {
  metadata: {
    id: 'bizdev_agents.injection.work-list-chips',
    title: 'Agent pipeline status',
    features: ['bizdev_agents.history.view'],
    requiredModules: ['prospects'],
    priority: 30,
  },
  columns: [
    {
      id: 'bizdev_agents_pipeline',
      header: 'Agents',
      headerKey: 'bizdev_agents.workList.column',
      accessorKey: '_bizdevAgents',
      sortable: false,
      cell: ({ getValue }) => React.createElement(PipelineChipCell, { value: getValue() }),
    },
  ],
}

export default widget
