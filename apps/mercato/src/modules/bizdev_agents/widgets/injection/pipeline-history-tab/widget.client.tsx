"use client"

import * as React from 'react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { PipelineTab } from '../../../components/PipelineTab'

function readSubject(context: unknown): { kind: 'person' | 'company'; id: string } | null {
  if (!context || typeof context !== 'object') return null
  const record = context as { resourceKind?: unknown; resourceId?: unknown; personId?: unknown; companyId?: unknown }
  if (typeof record.personId === 'string' && record.personId) return { kind: 'person', id: record.personId }
  if (typeof record.companyId === 'string' && record.companyId) return { kind: 'company', id: record.companyId }
  const id = typeof record.resourceId === 'string' ? record.resourceId : ''
  if (!id) return null
  if (record.resourceKind === 'customers.person') return { kind: 'person', id }
  if (record.resourceKind === 'customers.company') return { kind: 'company', id }
  return null
}

export default function PipelineHistoryTabWidget({ context }: InjectionWidgetComponentProps<unknown, unknown>) {
  const subject = readSubject(context)
  if (!subject) return null
  return <PipelineTab subject={subject} />
}
