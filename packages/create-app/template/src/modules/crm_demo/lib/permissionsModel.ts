export type PermissionLevel = 0 | 1 | 2

export type PermissionGroup = { key: string; name: string; targets: string[] }

export type PermissionUser = {
  id: string
  index: number
  name: string
  role: string
  team: string
  email: string
  rights: PermissionLevel[]
}

export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  { key: 'cells', name: 'Individual cells', targets: ['Q-1045 · Unit price', 'Q-1045 · Total before VAT', 'Q-1044 · Unit price', 'Q-1044 · Total before VAT', 'Northline Homes · Contact email'] },
  { key: 'deals', name: 'Deals', targets: ['Company', 'Contact email', 'Roof dimensions', 'Sales stage', 'Assigned owner'] },
  { key: 'quotes', name: 'Quotes', targets: ['Line items', 'Unit prices', 'Discounts', 'Totals', 'Validity'] },
  { key: 'pricing', name: 'Pricing engine', targets: ['Product rates', 'Cutting allowances', 'Factory costs', 'Profit margins', 'Freight rates'] },
  { key: 'workflows', name: 'Workflows', targets: ['Triggers', 'Conditions', 'Draft templates', 'Approval steps', 'Teams alerts'] },
  { key: 'email', name: 'Email', targets: ['Inbox', 'Customer thread', 'Reply subject', 'Draft body', 'Attachments'] },
  { key: 'integrations', name: 'Integrations', targets: ['Outlook settings', 'Teams channel', 'ERP mapping', 'Notion workspace', 'Data sync'] },
  { key: 'admin', name: 'Administration', targets: ['User profiles', 'Team roles', 'Cell permissions', 'Approval policy', 'Workspace settings'] },
]

export const TARGETS_PER_GROUP = 5
export const TARGET_COUNT = PERMISSION_GROUPS.length * TARGETS_PER_GROUP
export const MAX_PERMISSIONS = TARGET_COUNT * 2

const STAFF: ReadonlyArray<[string, string, string, number]> = [
  ['Alex Morgan', 'Sales manager', 'Sales', 34],
  ['Eva Kowalski', 'Administrator', 'Operations', 79],
  ['Noah Davis', 'Sales representative', 'Sales', 28],
  ['Clara Meijer', 'Pricing analyst', 'Finance', 42],
  ['Tom Klein', 'Production planner', 'Factory', 31],
  ['Sarah James', 'Account executive', 'Sales', 26],
  ['Milan Novak', 'Operations lead', 'Operations', 57],
  ['Lena Braun', 'Finance director', 'Finance', 49],
  ['Daniel Chen', 'Sales representative', 'Sales', 23],
  ['Natalie Stone', 'External reviewer', 'Partners', 12],
]

const TEAM_OFFSET: Record<string, number> = { Sales: 0, Finance: 5, Factory: 10, Operations: 15, Partners: 0 }

function slugOf(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
}

function initialRights(count: number, index: number, team: string): PermissionLevel[] {
  const editable = Math.min(Math.floor(count * 0.35) + (index % 3), Math.floor(count / 2))
  const visible = Math.min(TARGET_COUNT, count - editable)
  const offset = TEAM_OFFSET[team] ?? 0
  const order = [0, 1, 2, 3, 4, ...Array.from({ length: 35 }, (_, position) => 5 + ((position + offset) % 35))]
  const rights: PermissionLevel[] = Array(TARGET_COUNT).fill(0)
  order.slice(0, visible).forEach((key) => {
    rights[key] = 1
  })
  const editOrder = order.filter((key) => key !== 1 && key !== 3).concat([3, 1])
  editOrder
    .filter((key) => rights[key] > 0)
    .slice(0, count - visible)
    .forEach((key) => {
      rights[key] = 2
    })
  return rights
}

export function initialPermissionUsers(): PermissionUser[] {
  return STAFF.map(([name, role, team, count], index) => ({
    id: slugOf(name),
    index,
    name,
    role,
    team,
    email: `${name.toLowerCase().replace(' ', '.')}@ridge.example`,
    rights: initialRights(count, index, team),
  }))
}

export function countPermissions(rights: readonly number[]): number {
  return rights.reduce((sum, level) => sum + level, 0)
}

export function targetIndex(groupIndex: number, targetPosition: number): number {
  return groupIndex * TARGETS_PER_GROUP + targetPosition
}

export function toggleRight(rights: readonly PermissionLevel[], key: number, level: 1 | 2, checked: boolean): PermissionLevel[] {
  const next = rights.slice()
  next[key] = (checked ? level : level - 1) as PermissionLevel
  return next
}

export function normalizeRights(value: unknown): PermissionLevel[] | null {
  if (!Array.isArray(value) || value.length !== TARGET_COUNT) return null
  const rights: PermissionLevel[] = []
  for (const entry of value) {
    if (entry !== 0 && entry !== 1 && entry !== 2) return null
    rights.push(entry)
  }
  return rights
}

export function applyPermissionOverrides(stored: Record<string, unknown> | null | undefined): PermissionUser[] {
  const users = initialPermissionUsers()
  if (!stored || typeof stored !== 'object') return users
  return users.map((user) => {
    const override = normalizeRights(stored[user.id])
    return override ? { ...user, rights: override } : user
  })
}

export function findTargetKey(groupKey: string, target: string): number {
  const groupIndex = PERMISSION_GROUPS.findIndex((group) => group.key === groupKey)
  if (groupIndex < 0) return -1
  const position = PERMISSION_GROUPS[groupIndex].targets.indexOf(target)
  return position < 0 ? -1 : targetIndex(groupIndex, position)
}
