import type { AppContainer } from '@open-mercato/shared/lib/di/container'
import type { CalendarEventTypeRegistry } from '@open-mercato/core/modules/customers/calendar-event-types'
import { defineProcessDiRegistrar, registerProcessActivation } from '@open-mercato/shared/lib/di/process-registrar'
import { legalMeetingEventType } from './lib/legalMeetingType'

/**
 * Registers the "Legal meeting" calendar type with the customers registry as
 * well, so processes that do not load injection widgets (CLI seed, workers)
 * still accept `interactionType: 'legal_meeting'`.
 */
function registerCalendar(container: AppContainer): void {
  let registry: CalendarEventTypeRegistry | null = null
  try {
    registry = container.resolve<CalendarEventTypeRegistry>('calendarEventTypeRegistry')
  } catch {
    registry = null
  }
  registry?.upsert('legal_review', legalMeetingEventType)
}

export const register = defineProcessDiRegistrar((container: AppContainer) => {
  registerProcessActivation(container, () => registerCalendar(container))
}, { legacy: registerCalendar })
