import { createModuleEvents } from '@open-mercato/shared/modules/events'

const events = [
  { id: 'delivery_projects.project.created', label: 'Delivery Project Created', entity: 'project', category: 'crud', clientBroadcast: true },
  { id: 'delivery_projects.project.updated', label: 'Delivery Project Updated', entity: 'project', category: 'crud', clientBroadcast: true },
  { id: 'delivery_projects.project.deleted', label: 'Delivery Project Deleted', entity: 'project', category: 'crud', clientBroadcast: true },
  { id: 'delivery_projects.member.created', label: 'Project Member Added', entity: 'member', category: 'crud', clientBroadcast: true },
  { id: 'delivery_projects.member.updated', label: 'Project Member Updated', entity: 'member', category: 'crud', clientBroadcast: true },
  { id: 'delivery_projects.member.deleted', label: 'Project Member Removed', entity: 'member', category: 'crud', clientBroadcast: true },
  { id: 'delivery_projects.milestone.created', label: 'Project Milestone Created', entity: 'milestone', category: 'crud', clientBroadcast: true },
  { id: 'delivery_projects.milestone.updated', label: 'Project Milestone Updated', entity: 'milestone', category: 'crud', clientBroadcast: true },
  { id: 'delivery_projects.milestone.deleted', label: 'Project Milestone Deleted', entity: 'milestone', category: 'crud', clientBroadcast: true },
  { id: 'delivery_projects.milestone.completed', label: 'Project Milestone Completed', entity: 'milestone', category: 'lifecycle', clientBroadcast: true },
  { id: 'delivery_projects.milestone.reopened', label: 'Project Milestone Reopened', entity: 'milestone', category: 'lifecycle', clientBroadcast: true },
  { id: 'delivery_projects.template.created', label: 'Milestone Template Created', entity: 'template', category: 'crud' },
  { id: 'delivery_projects.template.updated', label: 'Milestone Template Updated', entity: 'template', category: 'crud' },
  { id: 'delivery_projects.template.deleted', label: 'Milestone Template Deleted', entity: 'template', category: 'crud' },
  { id: 'delivery_projects.lead_link.created', label: 'Lead Linked To Booked Call', entity: 'lead_link', category: 'crud' },
  { id: 'delivery_projects.lead_link.updated', label: 'Lead Link Updated', entity: 'lead_link', category: 'crud', excludeFromTriggers: true },
  { id: 'delivery_projects.lead_link.deleted', label: 'Lead Link Removed', entity: 'lead_link', category: 'crud' },
] as const

export const eventsConfig = createModuleEvents({
  moduleId: 'delivery_projects',
  events,
})

export const emitDeliveryEvent = eventsConfig.emit

export type DeliveryProjectsEventId = typeof events[number]['id']

export default eventsConfig
