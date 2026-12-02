import type { CalendarEventTypeWidget } from '@open-mercato/core/modules/customers/calendar-event-types'
import { legalMeetingEventType } from '../../../lib/legalMeetingType'

/**
 * Contributes the "Legal meeting" calendar event type. The editor panel that
 * shows the linked case is a component override (`widgets/components.ts`).
 */
const widget: CalendarEventTypeWidget = {
  metadata: {
    id: 'legal_review.injection.calendar-legal-meeting',
    title: 'Legal meeting calendar type',
    requiredModules: ['customers'],
  },
  Widget: () => null,
  eventTypes: [legalMeetingEventType],
}

export default widget
