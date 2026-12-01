export type ListResponse<T> = {
  items: T[]
  total?: number
  page?: number
  pageSize?: number
  totalPages?: number
  totalIsCapped?: boolean
}

export type MilestoneProgressDto = {
  total: number
  done: number
  skipped: number
  open: number
  allClosed: boolean
}

export type ProjectListItem = {
  id: string
  name: string
  dealId: string | null
  customerCompanyId: string | null
  customerCompanyName?: string | null
  customerPersonId: string | null
  customerPersonName?: string | null
  ownerUserId: string | null
  status: string
  startDate: string | null
  endDate: string | null
  description: string | null
  progress?: MilestoneProgressDto
  createdAt: string | null
  updatedAt: string | null
}

export type MemberListItem = {
  id: string
  projectId: string
  userId: string
  role: string
  updatedAt: string | null
}

export type MilestoneListItem = {
  id: string
  projectId: string
  title: string
  sequence: number
  dueDate: string | null
  status: string
  completedAt: string | null
  completedByUserId: string | null
  updatedAt: string | null
}

export type TemplateItemDto = {
  title: string
  offsetDays: number
  sequence: number
}

export type TemplateListItem = {
  id: string
  name: string
  isDefault: boolean
  items: TemplateItemDto[]
  updatedAt: string | null
}
