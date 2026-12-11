import * as React from 'react'
import type { InjectionColumnWidget } from '@open-mercato/shared/modules/widgets/injection'
import NordisClaimFactCell, { type NordisFactField } from './FactCell.client'

function factColumn(id: string, field: NordisFactField, headerKey: string, header: string, size: number) {
  return {
    id,
    header,
    headerKey,
    accessorKey: 'id',
    sortable: false,
    size,
    cell: ({ getValue }: { getValue: () => unknown }) => React.createElement(NordisClaimFactCell, { claimId: getValue(), field }),
  }
}

const widget: InjectionColumnWidget = {
  metadata: {
    id: 'nordis_demo.injection.claim-columns',
    title: 'Nordis claim list columns',
    description: 'Country, lot, milestone and "waiting for me" columns on the warranty claim list.',
    features: ['nordis_demo.view'],
    requiredModules: ['warranty_claims'],
    priority: 40,
  },
  columns: [
    factColumn('nordis_country', 'country', 'nordis_demo.columns.country', 'Country', 96),
    factColumn('nordis_product', 'sku', 'nordis_demo.columns.product', 'Product', 120),
    factColumn('nordis_lot', 'lotNumber', 'nordis_demo.columns.lot', 'Lot', 112),
    factColumn('nordis_milestone', 'milestone', 'nordis_demo.columns.milestone', 'Milestone', 120),
    factColumn('nordis_waiting', 'waitingForMe', 'nordis_demo.columns.waitingForMe', 'Waiting for me', 128),
  ],
}

export default widget
