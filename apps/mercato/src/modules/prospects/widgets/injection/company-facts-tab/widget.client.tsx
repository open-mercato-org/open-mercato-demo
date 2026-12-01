"use client"

import * as React from 'react'
import Link from 'next/link'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { Button } from '@open-mercato/ui/primitives/button'
import { PROSPECTS_FEATURES } from '../../../data/constants'
import { FactsPanel } from '../../../components/FactsPanel'
import { useProspectsAccess } from '../../../components/useProspectsAccess'

function readCompanyId(context: unknown): string | null {
  if (!context || typeof context !== 'object') return null
  const candidate = context as { resourceKind?: unknown; resourceId?: unknown; companyId?: unknown }
  if (typeof candidate.companyId === 'string' && candidate.companyId.trim()) return candidate.companyId
  if (candidate.resourceKind !== 'customers.company') return null
  return typeof candidate.resourceId === 'string' && candidate.resourceId.trim() ? candidate.resourceId : null
}

export default function CompanyFactsTabWidget({ context }: InjectionWidgetComponentProps<unknown, unknown>) {
  const t = useT()
  const access = useProspectsAccess()
  const companyId = readCompanyId(context)
  if (!companyId) return null
  return (
    <div className="space-y-4" data-testid="prospects-company-facts-tab">
      <div className="flex justify-end">
        <Button asChild size="sm" variant="outline">
          <Link href={`/backend/prospects/companies/${companyId}`}>{t('prospects.companyTab.open', 'Open seats and scores')}</Link>
        </Button>
      </div>
      <FactsPanel
        customerCompanyId={companyId}
        canManage={access.can(PROSPECTS_FEATURES.factsManage)}
        canConfirm={access.can(PROSPECTS_FEATURES.factsConfirm)}
      />
    </div>
  )
}
