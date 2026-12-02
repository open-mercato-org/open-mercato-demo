import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  { id: 'legal_review.matter.created', label: 'Legal Matter Created', entity: 'matter', category: 'crud' },
  { id: 'legal_review.matter.updated', label: 'Legal Matter Updated', entity: 'matter', category: 'crud' },
  { id: 'legal_review.matter.deleted', label: 'Legal Matter Deleted', entity: 'matter', category: 'crud' },
  { id: 'legal_review.case.created', label: 'Legal Case Created', entity: 'case', category: 'crud' },
  { id: 'legal_review.case.updated', label: 'Legal Case Updated', entity: 'case', category: 'crud' },
  { id: 'legal_review.case.deleted', label: 'Legal Case Deleted', entity: 'case', category: 'crud' },
  { id: 'legal_review.matter.released', label: 'Legal Matter Released', entity: 'matter', category: 'lifecycle', clientBroadcast: true },
] as const

export const eventsConfig = createModuleEvents({ moduleId: 'legal_review', events })
export const emitLegalReviewEvent = eventsConfig.emit
export default eventsConfig
