"use client"

import * as React from 'react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { FindCompaniesButton } from '../../../components/FindCompaniesButton'

function readStrategy(context: unknown): { strategyId: string; published: boolean } | null {
  if (!context || typeof context !== 'object') return null
  const record = context as { strategyId?: unknown; currentVersionId?: unknown }
  if (typeof record.strategyId !== 'string' || record.strategyId.length === 0) return null
  return { strategyId: record.strategyId, published: typeof record.currentVersionId === 'string' && record.currentVersionId.length > 0 }
}

export default function FindCompaniesButtonWidget({ context }: InjectionWidgetComponentProps<unknown, unknown>) {
  const strategy = readStrategy(context)
  if (!strategy) return null
  return <FindCompaniesButton strategyId={strategy.strategyId} published={strategy.published} />
}
