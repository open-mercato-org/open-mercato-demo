"use client"

import * as React from 'react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { StrategyAgentActivity } from '../../../components/StrategyAgentActivity'

function readStrategyId(context: unknown): string | null {
  if (!context || typeof context !== 'object') return null
  const record = context as { strategyId?: unknown }
  return typeof record.strategyId === 'string' && record.strategyId.length > 0 ? record.strategyId : null
}

export default function StrategyAgentActivityWidget({ context }: InjectionWidgetComponentProps<unknown, unknown>) {
  const strategyId = readStrategyId(context)
  if (!strategyId) return null
  return <StrategyAgentActivity strategyId={strategyId} />
}
