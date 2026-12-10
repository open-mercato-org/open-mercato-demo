import * as React from 'react'
import type { InjectionColumnWidget } from '@open-mercato/shared/modules/widgets/injection'
import SelenaClaimFactCell, { type SelenaFactField } from './FactCell.client'

function factColumn(id: string, field: SelenaFactField, headerKey: string, header: string, size: number) {
  return {
    id,
    header,
    headerKey,
    accessorKey: 'id',
    sortable: false,
    size,
    cell: ({ getValue }: { getValue: () => unknown }) => React.createElement(SelenaClaimFactCell, { claimId: getValue(), field }),
  }
}

const widget: InjectionColumnWidget = {
  metadata: {
    id: 'selena_demo.injection.claim-columns',
    title: 'Selena claim list columns',
    description: 'Country, lot, milestone and "waiting for me" columns on the warranty claim list.',
    features: ['selena_demo.view'],
    requiredModules: ['warranty_claims'],
    priority: 40,
  },
  columns: [
    factColumn('selena_country', 'country', 'selena_demo.columns.country', 'Country', 96),
    factColumn('selena_product', 'sku', 'selena_demo.columns.product', 'Product', 120),
    factColumn('selena_lot', 'lotNumber', 'selena_demo.columns.lot', 'Lot', 112),
    factColumn('selena_milestone', 'milestone', 'selena_demo.columns.milestone', 'Milestone', 120),
    factColumn('selena_waiting', 'waitingForMe', 'selena_demo.columns.waitingForMe', 'Waiting for me', 128),
  ],
}

export default widget
