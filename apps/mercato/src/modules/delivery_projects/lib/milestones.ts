import { DEFAULT_TEMPLATE_ITEMS, type MilestoneStatus } from '../data/constants'
import type { MilestoneTemplateItem } from '../data/entities'

const DATE_ONLY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export function toDateOnly(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (DATE_ONLY_PATTERN.test(trimmed)) return trimmed
    const parsed = new Date(trimmed)
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString().slice(0, 10)
  }
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null
    const year = value.getFullYear()
    const month = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
  }
  return null
}

export function addDaysToDateOnly(startDate: string, days: number): string {
  const match = DATE_ONLY_PATTERN.exec(startDate)
  if (!match) throw new Error(`[internal] invalid date-only value: ${startDate}`)
  const base = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  const shifted = new Date(base + days * 24 * 60 * 60 * 1000)
  return shifted.toISOString().slice(0, 10)
}

export type PlannedMilestone = {
  title: string
  sequence: number
  dueDate: string
}

export function planMilestones(startDate: string, items: ReadonlyArray<MilestoneTemplateItem>): PlannedMilestone[] {
  return [...items]
    .sort((left, right) => left.sequence - right.sequence || left.offsetDays - right.offsetDays)
    .map((item) => ({
      title: item.title,
      sequence: item.sequence,
      dueDate: addDaysToDateOnly(startDate, item.offsetDays),
    }))
}

export function resolveTemplateItems(items: ReadonlyArray<MilestoneTemplateItem> | null | undefined): MilestoneTemplateItem[] {
  if (Array.isArray(items) && items.length > 0) return items.map((item) => ({ ...item }))
  return DEFAULT_TEMPLATE_ITEMS.map((item) => ({ ...item }))
}

export type MilestoneProgress = {
  total: number
  done: number
  skipped: number
  open: number
  allClosed: boolean
}

export function computeMilestoneProgress(statuses: ReadonlyArray<MilestoneStatus | string>): MilestoneProgress {
  let done = 0
  let skipped = 0
  let open = 0
  for (const status of statuses) {
    if (status === 'done') done += 1
    else if (status === 'skipped') skipped += 1
    else open += 1
  }
  const total = statuses.length
  return { total, done, skipped, open, allClosed: total > 0 && open === 0 }
}

export function shouldSuggestProjectDone(projectStatus: string, progress: MilestoneProgress): boolean {
  if (!progress.allClosed) return false
  return projectStatus !== 'done' && projectStatus !== 'cancelled'
}
