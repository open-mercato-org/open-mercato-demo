import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  { id: 'outreach.draft.created', label: 'Outreach Draft Created', entity: 'draft', category: 'crud', clientBroadcast: true },
  { id: 'outreach.draft.updated', label: 'Outreach Draft Updated', entity: 'draft', category: 'crud', clientBroadcast: true, excludeFromTriggers: true },
  { id: 'outreach.draft.deleted', label: 'Outreach Draft Deleted', entity: 'draft', category: 'crud', excludeFromTriggers: true },
  { id: 'outreach.draft.edited', label: 'Outreach Draft Edited', entity: 'draft', category: 'lifecycle' },
  { id: 'outreach.draft.approved', label: 'Outreach Draft Approved', entity: 'draft', category: 'lifecycle', clientBroadcast: true },
  { id: 'outreach.draft.discarded', label: 'Outreach Draft Discarded', entity: 'draft', category: 'lifecycle' },
  { id: 'outreach.draft.superseded', label: 'Outreach Draft Superseded', entity: 'draft', category: 'lifecycle' },
  { id: 'outreach.touch.created', label: 'Outreach Touch Created', entity: 'touch', category: 'crud', excludeFromTriggers: true },
  { id: 'outreach.touch.updated', label: 'Outreach Touch Updated', entity: 'touch', category: 'crud', excludeFromTriggers: true },
  { id: 'outreach.touch.deleted', label: 'Outreach Touch Deleted', entity: 'touch', category: 'crud', excludeFromTriggers: true },
  { id: 'outreach.touch.logged', label: 'Outreach Touch Logged', entity: 'touch', category: 'lifecycle', clientBroadcast: true },
  { id: 'outreach.touch.outcome_changed', label: 'Outreach Touch Outcome Changed', entity: 'touch', category: 'lifecycle', clientBroadcast: true },
  { id: 'outreach.call.booked', label: 'Call Booked', entity: 'touch', category: 'lifecycle' },
  { id: 'outreach.prospect.follow_up_due', label: 'Prospect Follow-up Due', entity: 'prospect', category: 'lifecycle' },
  { id: 'outreach.prospect.on_hold', label: 'Prospect Put On Hold', entity: 'prospect', category: 'lifecycle' },
  { id: 'outreach.prospect.resumed', label: 'Prospect Outreach Resumed', entity: 'prospect', category: 'lifecycle' },
] as const

export const eventsConfig = createModuleEvents({ moduleId: 'outreach', events })

export const emitOutreachEvent = eventsConfig.emit

export type OutreachEventId = (typeof events)[number]['id']

export default eventsConfig
