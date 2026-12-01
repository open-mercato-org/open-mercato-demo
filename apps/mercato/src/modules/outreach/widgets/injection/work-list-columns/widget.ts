import * as React from 'react'
import type { InjectionColumnWidget } from '@open-mercato/shared/modules/widgets/injection'
import { DraftStatusCell } from '../../../components/WorkListCells'

const widget: InjectionColumnWidget = {
  metadata: {
    id: 'outreach.injection.work-list-columns',
    title: 'Outreach draft status',
    features: ['outreach.view'],
    requiredModules: ['prospects'],
    priority: 40,
  },
  columns: [
    {
      id: 'outreach_draft_status',
      header: 'Draft',
      headerKey: 'outreach.workList.draftColumn',
      accessorKey: '_outreach',
      sortable: false,
      cell: ({ getValue }) => React.createElement(DraftStatusCell, { value: getValue() }),
    },
  ],
}

export default widget
