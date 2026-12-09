"use client"

import * as React from 'react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { CompanyAgentActivity } from '../../../components/CompanyAgentActivity'

function readCompanyId(context: unknown): string | null {
  if (!context || typeof context !== 'object') return null
  const record = context as { companyId?: unknown }
  return typeof record.companyId === 'string' && record.companyId.length > 0 ? record.companyId : null
}

export default function CompanyAgentActivityWidget({ context }: InjectionWidgetComponentProps<unknown, unknown>) {
  const companyId = readCompanyId(context)
  if (!companyId) return null
  return <CompanyAgentActivity companyId={companyId} />
}
