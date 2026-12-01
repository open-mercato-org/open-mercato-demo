import type { InjectionRowActionWidget } from '@open-mercato/shared/modules/widgets/injection'

const widget: InjectionRowActionWidget = {
  metadata: {
    id: 'outreach.injection.work-list-row-actions',
    title: 'Open outreach draft',
    features: ['outreach.view'],
    requiredModules: ['prospects'],
    priority: 40,
  },
  rowActions: [
    {
      id: 'outreach.open-draft',
      label: 'outreach.workList.openDraft',
      onSelect: (row, context) => {
        if (!row || typeof row !== 'object') return
        const record = row as Record<string, unknown>
        if (record.kind !== undefined && record.kind !== 'prospect') return
        const id = record.id
        if (typeof id !== 'string' || id.length === 0) return
        const navigate = (context as { navigate?: (href: string) => void } | null)?.navigate
        if (typeof navigate !== 'function') return
        navigate(`/backend/outreach/prospects/${encodeURIComponent(id)}`)
      },
    },
  ],
}

export default widget
