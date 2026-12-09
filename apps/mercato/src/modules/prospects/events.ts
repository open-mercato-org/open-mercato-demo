import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  { id: 'prospects.company.added', label: 'Prospect Company Added', entity: 'company', category: 'custom', clientBroadcast: true },
  { id: 'prospects.fact.recorded', label: 'Company Fact Recorded', entity: 'fact', category: 'custom', clientBroadcast: true },
  { id: 'prospects.fact.confirmed', label: 'Company Fact Confirmed', entity: 'fact', category: 'custom', clientBroadcast: true },
  { id: 'prospects.fact.rejected', label: 'Company Fact Rejected', entity: 'fact', category: 'custom', clientBroadcast: true },
  { id: 'prospects.seat.set', label: 'Seat Set', entity: 'seat', category: 'custom', clientBroadcast: true },
  { id: 'prospects.seat.promoted', label: 'Seat Promoted', entity: 'seat', category: 'custom' },
  { id: 'prospects.seat.removed', label: 'Seat Removed', entity: 'seat', category: 'custom' },
  { id: 'prospects.connections.imported', label: 'Team Connections Imported', entity: 'connection', category: 'custom' },
  { id: 'prospects.connection.changed', label: 'Team Connection Changed', entity: 'connection', category: 'custom' },
  { id: 'prospects.connection.matched', label: 'Team Connection Matched', entity: 'connection', category: 'custom' },
  { id: 'prospects.prospect.created', label: 'Prospect Created', entity: 'prospect', category: 'custom', clientBroadcast: true },
  { id: 'prospects.prospect.warmth_set', label: 'Prospect Warmth Set', entity: 'prospect', category: 'custom' },
  { id: 'prospects.prospect.scored', label: 'Prospect Scored', entity: 'prospect', category: 'custom', clientBroadcast: true },
  { id: 'prospects.prospect.owner_changed', label: 'Prospect Owner Changed', entity: 'prospect', category: 'custom' },
  { id: 'prospects.prospect.operator_changed', label: 'Prospect Operator Changed', entity: 'prospect', category: 'custom' },
  { id: 'prospects.prospect.outreach_state_changed', label: 'Prospect Outreach State Changed', entity: 'prospect', category: 'custom' },
  { id: 'prospects.company_profile.research_status_changed', label: 'Company Research Status Changed', entity: 'company_profile', category: 'custom', clientBroadcast: true, excludeFromTriggers: true },
  { id: 'prospects.import.completed', label: 'Company Import Completed', entity: 'import', category: 'lifecycle', excludeFromTriggers: true },
] as const

export const eventsConfig = createModuleEvents({ moduleId: 'prospects', events })

export const emitProspectsEvent = eventsConfig.emit

export type ProspectsEventId = (typeof events)[number]['id']

export default eventsConfig
