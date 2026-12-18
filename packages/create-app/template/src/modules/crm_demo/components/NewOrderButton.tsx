"use client"

import * as React from 'react'
import { Plus } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { requestBoardRefresh, runDemoAction } from './demoStore'

type NewOrderMutationContext = {
  formId: string
  resourceKind: string
  retryLastMutation: () => Promise<boolean>
}

export function NewOrderButton({ className }: { className?: string }): React.ReactElement {
  const t = useT()
  const { runMutation, retryLastMutation } = useGuardedMutation<NewOrderMutationContext>({
    contextId: 'crm-demo-new-order',
  })
  const context = React.useMemo<NewOrderMutationContext>(
    () => ({ formId: 'crm-demo-new-order', resourceKind: 'crm_demo.order', retryLastMutation }),
    [retryLastMutation],
  )

  const handleClick = React.useCallback(() => {
    void runMutation({
      operation: async () => {
        const state = await runDemoAction('/api/crm_demo/orders')
        if (!state) throw new Error('[internal] crm_demo new order failed')
        return state
      },
      context,
      mutationPayload: { action: 'crm_demo.order.create' },
    })
      .then(() => requestBoardRefresh())
      .catch(() => flash(t('crm_demo.newOrder.failed', 'Could not create a new order.'), 'error'))
  }, [context, runMutation, t])

  return (
    <Button type="button" onClick={handleClick} className={className} data-testid="crm-demo-new-order">
      <Plus className="size-4" aria-hidden="true" />
      {t('crm_demo.newOrder.label', 'New order')}
    </Button>
  )
}

export default NewOrderButton
