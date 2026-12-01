"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'

type MutationContext = {
  formId: string
  resourceKind: string
  resourceId: string
  retryLastMutation: () => Promise<boolean>
}

export function useProspectsMutation(contextId: string) {
  const t = useT()
  const { runMutation, retryLastMutation } = useGuardedMutation<MutationContext>({
    contextId,
    blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation'),
  })
  return React.useCallback(
    async <T,>(params: { resourceKind: string; resourceId: string; payload: Record<string, unknown>; operation: () => Promise<T> }) =>
      runMutation({
        operation: params.operation,
        mutationPayload: params.payload,
        context: { formId: contextId, resourceKind: params.resourceKind, resourceId: params.resourceId, retryLastMutation },
      }),
    [contextId, retryLastMutation, runMutation],
  )
}
