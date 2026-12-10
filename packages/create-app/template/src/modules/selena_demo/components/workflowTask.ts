import { apiCall, withScopedApiRequestHeaders } from '@open-mercato/ui/backend/utils/apiCall'
import { buildOptimisticLockHeader } from '@open-mercato/ui/backend/utils/optimisticLock'

export type TaskAccess = {
  canComplete: boolean
  canClaim: boolean
  canReassign: boolean
  updatedAt: string | null
}

type TaskDetailResponse = {
  data?: { canComplete?: boolean; canClaim?: boolean; canReassign?: boolean; updatedAt?: string | null }
}

export function readTaskAccess(body: TaskDetailResponse | null | undefined): TaskAccess | null {
  const data = body?.data
  if (!data) return null
  return {
    canComplete: data.canComplete === true,
    canClaim: data.canClaim === true,
    canReassign: data.canReassign === true,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
  }
}

export function canTakeTask(access: TaskAccess | null, viewerUserId: string | null | undefined): boolean {
  if (!access) return false
  return access.canComplete || access.canClaim || (access.canReassign && !!viewerUserId)
}

export function failureMessage(body: unknown, fallback: string): string {
  const error = body && typeof body === 'object' ? (body as { error?: unknown }).error : null
  return typeof error === 'string' && error.length > 0 ? error : fallback
}

export async function loadTaskAccess(taskId: string): Promise<TaskAccess | null> {
  const response = await apiCall<TaskDetailResponse>(`/api/workflows/tasks/${taskId}`)
  return response.ok ? readTaskAccess(response.result) : null
}

export async function takeWorkflowTask(params: {
  taskId: string
  access: TaskAccess
  viewerUserId: string | null | undefined
  claimFailedMessage: string
  notAllowedMessage: string
}): Promise<void> {
  const { taskId, access, viewerUserId } = params
  if (access.canComplete) return
  if (access.canClaim) {
    const claimed = await apiCall(`/api/workflows/tasks/${taskId}/claim`, { method: 'POST' })
    if (!claimed.ok) throw new Error(failureMessage(claimed.result, params.claimFailedMessage))
    return
  }
  if (access.canReassign && viewerUserId) {
    const reassigned = await withScopedApiRequestHeaders(buildOptimisticLockHeader(access.updatedAt), () =>
      apiCall(`/api/workflows/tasks/${taskId}/reassign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ assignedTo: viewerUserId }),
      }),
    )
    if (!reassigned.ok) throw new Error(failureMessage(reassigned.result, params.claimFailedMessage))
    return
  }
  throw new Error(params.notAllowedMessage)
}

export async function completeWorkflowTask(params: {
  taskId: string
  formData: Record<string, string>
  comments?: string
  failedMessage: string
}): Promise<unknown> {
  const completed = await apiCall(`/api/workflows/tasks/${params.taskId}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ formData: params.formData, comments: params.comments }),
  })
  if (!completed.ok) throw new Error(failureMessage(completed.result, params.failedMessage))
  return completed.result
}
