export type TimelineView<T> = { visible: T[]; hiddenCount: number }

export function visibleTimeline<T>(touches: T[], limit?: number): TimelineView<T> {
  if (limit === undefined || limit < 0 || touches.length <= limit) return { visible: touches, hiddenCount: 0 }
  return { visible: touches.slice(0, limit), hiddenCount: touches.length - limit }
}

export type WorkspaceSurface = 'company-detail' | 'work-list'

export type WorkspaceWidgetContext = {
  prospectId: string
  surface: WorkspaceSurface | null
  onChanged: (() => void) | null
}

export function readWorkspaceContext(context: unknown): WorkspaceWidgetContext | null {
  if (!context || typeof context !== 'object') return null
  const record = context as Record<string, unknown>
  const prospectId = typeof record.prospectId === 'string' ? record.prospectId.trim() : ''
  if (!prospectId) return null
  const surface = record.surface === 'company-detail' || record.surface === 'work-list' ? record.surface : null
  const onChanged = typeof record.onChanged === 'function' ? (record.onChanged as () => void) : null
  return { prospectId, surface, onChanged }
}
