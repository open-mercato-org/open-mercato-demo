"use client"

import * as React from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import { LoadingMessage, ErrorMessage } from '@open-mercato/ui/backend/detail'
import { readApiResultOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { getDemoState, refreshDemoState, setDemoState } from '../../../components/demoStore'
import { CRM_DEMO_SESSION_KEYS } from '../../../lib/theme'
import type { DemoState } from '../../../lib/types'

const PIPELINE_PATH = '/backend/customers/deals/pipeline'

type MutationContext = { formId: string; resourceKind: string; retryLastMutation: () => Promise<boolean> }

function needsSeed(state: DemoState | null): boolean {
  return !state || !state.pipelineId || state.orders.length === 0
}

export default function CrmDemoDealsPage() {
  const t = useT()
  const router = useRouter()
  const searchParams = useSearchParams()
  const replyId = searchParams?.get('reply') ?? null
  const [error, setError] = React.useState<string | null>(null)
  const startedRef = React.useRef(false)
  const { runMutation, retryLastMutation } = useGuardedMutation<MutationContext>({
    contextId: 'crm-demo-deals',
    blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation'),
  })

  React.useEffect(() => {
    if (startedRef.current) return
    startedRef.current = true
    const run = async () => {
      try {
        let state = await refreshDemoState()
        if (needsSeed(state)) {
          const seeded = await runMutation({
            operation: () => readApiResultOrThrow<DemoState>('/api/crm_demo/runner/seed', { method: 'POST' }),
            context: { formId: 'crm-demo-deals', resourceKind: 'crm_demo.runner', retryLastMutation },
            mutationPayload: { action: 'seed' },
          })
          if (seeded && Array.isArray(seeded.orders)) setDemoState(seeded)
          state = getDemoState()
        }
        if (!state || !state.pipelineId) {
          setError(t('crm_demo.deals.errors.noPipeline', 'The roofing pipeline is not ready yet. Run the demo seed and try again.'))
          return
        }
        if (replyId) {
          try {
            window.sessionStorage.setItem(CRM_DEMO_SESSION_KEYS.pendingReply, replyId)
          } catch {
            // ignore storage failures
          }
        }
        router.replace(`${PIPELINE_PATH}?pipelineId=${encodeURIComponent(state.pipelineId)}`)
      } catch (err) {
        setError(err instanceof Error && err.message ? err.message : t('crm_demo.deals.errors.failed', 'Could not open the demo deals board.'))
      }
    }
    void run()
  }, [replyId, retryLastMutation, router, runMutation, t])

  return (
    <Page>
      <PageBody>
        {error ? (
          <ErrorMessage label={error} />
        ) : (
          <LoadingMessage label={t('crm_demo.deals.loading', 'Opening the roofing pipeline…')} />
        )}
      </PageBody>
    </Page>
  )
}
