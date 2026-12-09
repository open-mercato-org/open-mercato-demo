"use client"

import * as React from 'react'
import { Building2, CheckCheck, Flame, Handshake, Microscope, Send } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { KpiCard } from '@open-mercato/ui/backend/charts'
import type { CockpitKpis } from '../../lib/cockpitModel'
import { useAnimatedNumber, useRecentChange } from './useAnimatedNumber'

const CHANGE_HOLD_MS = 2500

type KpiDefinition = {
  key: keyof CockpitKpis
  labelKey: string
  fallback: string
  icon: LucideIcon
  iconClassName: string
}

const KPI_DEFINITIONS: KpiDefinition[] = [
  { key: 'companies', labelKey: 'bizdev_agents.cockpit.kpi.companies', fallback: 'Companies found', icon: Building2, iconClassName: 'text-status-info-icon' },
  { key: 'researched', labelKey: 'bizdev_agents.cockpit.kpi.researched', fallback: 'Researched', icon: Microscope, iconClassName: 'text-status-info-icon' },
  { key: 'hot', labelKey: 'bizdev_agents.cockpit.kpi.hot', fallback: 'Hot prospects', icon: Flame, iconClassName: 'text-status-error-icon' },
  { key: 'awaitingApproval', labelKey: 'bizdev_agents.cockpit.kpi.awaitingApproval', fallback: 'Awaiting your approval', icon: CheckCheck, iconClassName: 'text-status-warning-icon' },
  { key: 'inOutreach', labelKey: 'bizdev_agents.cockpit.kpi.inOutreach', fallback: 'In outreach', icon: Send, iconClassName: 'text-status-info-icon' },
  { key: 'converted', labelKey: 'bizdev_agents.cockpit.kpi.converted', fallback: 'Deals & projects', icon: Handshake, iconClassName: 'text-status-success-icon' },
]

function formatCount(value: number): string {
  return String(Math.round(value))
}

function KpiTile({ definition, value }: { definition: KpiDefinition; value: number }) {
  const t = useT()
  const animated = useAnimatedNumber(value)
  const delta = useRecentChange(value, CHANGE_HOLD_MS)
  const Icon = definition.icon
  const highlighted = delta !== null && delta !== 0
  return (
    <KpiCard
      title={t(definition.labelKey, definition.fallback)}
      value={animated}
      formatValue={formatCount}
      className={`transition-shadow duration-700 ${highlighted ? 'shadow-md ring-2 ring-status-success-border' : 'shadow-xs'}`}
      headerAction={<Icon className={`size-4 ${definition.iconClassName}`} aria-hidden="true" />}
      footer={
        <div className="h-5">
          {highlighted ? (
          <span
            className="inline-flex animate-in fade-in slide-in-from-bottom-1 rounded-full bg-status-success-bg px-2 py-0.5 text-xs font-medium text-status-success-text"
            data-testid={`bizdev-cockpit-kpi-delta-${definition.key}`}
          >
            {delta > 0 ? `+${delta}` : String(delta)}
          </span>
          ) : null}
        </div>
      }
    />
  )
}

export function KpiStrip({ kpis }: { kpis: CockpitKpis }) {
  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" data-testid="bizdev-cockpit-kpis">
      {KPI_DEFINITIONS.map((definition) => (
        <KpiTile key={definition.key} definition={definition} value={kpis[definition.key]} />
      ))}
    </div>
  )
}
