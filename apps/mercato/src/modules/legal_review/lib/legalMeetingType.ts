import type { CalendarEventTypeDefinition } from '@open-mercato/core/modules/customers/calendar-event-types'
import { LEGAL_MEETING_EVENT_TYPE_KEY, LEGAL_MEETING_PANEL_KEY } from './constants'

/** A client meeting about legal work; the editor shows its legal case. */
export const legalMeetingEventType: CalendarEventTypeDefinition = {
  key: LEGAL_MEETING_EVENT_TYPE_KEY,
  label: 'Legal meeting',
  labelKey: 'legal_review.calendar.legalMeeting',
  icon: 'lucide:scale',
  color: '#7c3aed',
  adminConfigurable: false,
  panelKey: LEGAL_MEETING_PANEL_KEY,
  behavior: {
    schemaVersion: 1,
    baseKind: 'meeting',
    selectable: true,
    order: 50,
    fields: {
      endTime: true,
      allDay: false,
      recurrence: false,
      location: 'location',
      people: 'attendees',
      priority: false,
      resources: true,
    },
    customFieldsetIds: [],
  },
}

export function isLegalMeetingPanel(props: { definition: { key: string }; panelKey?: string }): boolean {
  return props.definition.key === LEGAL_MEETING_EVENT_TYPE_KEY && props.panelKey === LEGAL_MEETING_PANEL_KEY
}
