"use client"

import * as React from 'react'
import {
  AlertTriangle,
  Bot,
  Boxes,
  CloudSun,
  FileText,
  Layers,
  ListChecks,
  Mail,
  Package,
  Receipt,
  Scale,
  Search,
  Users,
  Wrench,
  type LucideIcon,
} from 'lucide-react'
import { normalizeToolName } from '../labels'
import { agentRole, type AgentRole } from './auditPresentation'

const ROLE_ICONS: Record<AgentRole, LucideIcon> = {
  researcher: Search,
  decider: Scale,
  communicator: Mail,
  lot: Layers,
  other: Bot,
}

const ROLE_TONES: Record<AgentRole, string> = {
  researcher: 'bg-status-info-bg text-status-info-icon',
  decider: 'bg-brand-violet/10 text-brand-violet',
  communicator: 'bg-status-success-bg text-status-success-icon',
  lot: 'bg-status-warning-bg text-status-warning-icon',
  other: 'bg-muted text-muted-foreground',
}

export function AgentAvatar({ agentId, size = 'md' }: { agentId: string | null | undefined; size?: 'sm' | 'md' }) {
  const role = agentRole(agentId)
  const Icon = ROLE_ICONS[role]
  const box = size === 'sm' ? 'size-7' : 'size-9'
  const icon = size === 'sm' ? 'size-3.5' : 'size-4'
  return (
    <span className={`flex ${box} shrink-0 items-center justify-center rounded-full ${ROLE_TONES[role]}`} aria-hidden>
      <Icon className={icon} />
    </span>
  )
}

const TOOL_ICONS: Record<string, LucideIcon> = {
  get_claim: Mail,
  find_customer: Users,
  find_invoice: Receipt,
  get_product: Package,
  get_lot: Boxes,
  get_weather: CloudSun,
  list_claims_for_lot: Layers,
  list_claim_statuses: ListChecks,
  get_lot_alert: AlertTriangle,
  get_document: FileText,
}

export function ToolIcon({ tool, className }: { tool: string; className?: string }) {
  const Icon = TOOL_ICONS[normalizeToolName(tool)] ?? Wrench
  return <Icon className={className ?? 'size-3.5'} aria-hidden />
}
