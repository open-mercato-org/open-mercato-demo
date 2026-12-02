import * as React from 'react'
import type { ComponentOverride } from '@open-mercato/shared/modules/widgets/component-registry'
import { ComponentReplacementHandles } from '@open-mercato/shared/modules/widgets/component-registry'
import type { CalendarEventTypePanelProps } from '@open-mercato/core/modules/customers/calendar-event-types'
import { LegalMeetingPanel } from '../components/LegalMeetingPanel'
import { isLegalMeetingPanel } from '../lib/legalMeetingType'

/**
 * Declared locally (not imported) so the static extension-fact extractor can
 * fold the handle — see `example/widgets/components.ts`.
 */
const EVENT_TYPE_PANEL_HANDLE = ComponentReplacementHandles.section('customers.calendar-event-editor', 'type-panel')

/**
 * Wraps the calendar editor panel: for the "Legal meeting" type it renders the
 * default fields plus the legal case panel; every other type is unchanged.
 */
export function withLegalMeetingPanel(
  Original: React.ComponentType<CalendarEventTypePanelProps>,
): React.ComponentType<CalendarEventTypePanelProps> {
  function LegalReviewEventTypePanel(props: CalendarEventTypePanelProps) {
    if (!isLegalMeetingPanel(props)) return React.createElement(Original, props)
    return React.createElement(LegalMeetingPanel, props, React.createElement(Original, props))
  }
  return LegalReviewEventTypePanel
}

export const componentOverrides: ComponentOverride[] = [
  {
    target: { componentId: EVENT_TYPE_PANEL_HANDLE },
    priority: 60,
    metadata: { module: 'legal_review' },
    wrapper: (Original) =>
      withLegalMeetingPanel(Original as React.ComponentType<CalendarEventTypePanelProps>) as React.ComponentType<unknown>,
  },
]

export default componentOverrides
