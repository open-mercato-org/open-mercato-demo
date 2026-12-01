"use client"

import * as React from 'react'
import type { InjectionWidgetComponentProps } from '@open-mercato/shared/modules/widgets/injection'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { ErrorMessage, LoadingMessage } from '@open-mercato/ui/backend/detail'
import { EmptyState } from '@open-mercato/ui/primitives/empty-state'
import { PROSPECTS_FEATURES } from '../../../data/constants'
import { fetchProspectsList, loadStrategyOptions, loadTeam } from '../../../components/api'
import { FactsPanel } from '../../../components/FactsPanel'
import { ProspectCard } from '../../../components/ProspectCard'
import { useProspectsAccess } from '../../../components/useProspectsAccess'
import type { ConnectionItem, ProspectItem, StrategyOption, TeamMember } from '../../../components/types'

function readPersonId(context: unknown): string | null {
  if (!context || typeof context !== 'object') return null
  const candidate = context as { resourceKind?: unknown; resourceId?: unknown; personId?: unknown }
  if (typeof candidate.personId === 'string' && candidate.personId.trim()) return candidate.personId
  if (candidate.resourceKind !== 'customers.person') return null
  return typeof candidate.resourceId === 'string' && candidate.resourceId.trim() ? candidate.resourceId : null
}

export default function PersonProspectCardWidget({ context }: InjectionWidgetComponentProps<unknown, unknown>) {
  const t = useT()
  const access = useProspectsAccess()
  const personId = readPersonId(context)
  const [prospects, setProspects] = React.useState<ProspectItem[]>([])
  const [connections, setConnections] = React.useState<ConnectionItem[]>([])
  const [strategies, setStrategies] = React.useState<StrategyOption[]>([])
  const [team, setTeam] = React.useState<TeamMember[]>([])
  const [loading, setLoading] = React.useState(true)
  const [error, setError] = React.useState<string | null>(null)
  const [reloadKey, setReloadKey] = React.useState(0)

  React.useEffect(() => {
    if (!personId) return
    let cancelled = false
    setLoading(true)
    setError(null)
    Promise.all([
      fetchProspectsList<ProspectItem>('/prospects', { customerPersonId: personId, pageSize: '10' }),
      fetchProspectsList<ConnectionItem>('/connections', { customerPersonId: personId, scope: 'team', pageSize: '50' }),
      loadStrategyOptions(),
      loadTeam(),
    ])
      .then(([prospectList, connectionList, strategyOptions, members]) => {
        if (cancelled) return
        setProspects(prospectList.items)
        setConnections(connectionList.items)
        setStrategies(strategyOptions)
        setTeam(members)
      })
      .catch(() => {
        if (!cancelled) setError(t('prospects.personTab.error', 'Failed to load the prospect.'))
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [personId, reloadKey, t])

  if (!personId) return null
  if (loading) return <LoadingMessage label={t('prospects.personTab.loading', 'Loading prospect…')} />
  if (error) return <ErrorMessage label={error} />
  if (prospects.length === 0) {
    return <EmptyState title={t('prospects.personTab.empty', 'This person is not a prospect in any strategy')} />
  }
  const strategyNames = new Map(strategies.map((strategy) => [strategy.id, strategy.name]))
  const teamNames = new Map(team.map((member) => [member.id, member.name || member.email || member.id]))
  const companyIds = Array.from(new Set(prospects.map((prospect) => prospect.customerCompanyId)))

  return (
    <div className="space-y-4" data-testid="prospects-person-card">
      {connections.length > 0 ? (
        <p className="text-sm" data-testid="prospects-person-connections">
          {t('prospects.personTab.knownBy', 'Known by: {names}', {
            names: connections
              .map((connection) => `${teamNames.get(connection.userId) ?? connection.userId} (${t(`prospects.connections.strength.${connection.strength}`, connection.strength)})`)
              .join(', '),
          })}
        </p>
      ) : null}
      {prospects.map((prospect) => (
        <ProspectCard
          key={prospect.id}
          prospect={prospect}
          access={access}
          team={team}
          strategyName={strategyNames.get(prospect.strategyId) ?? null}
          onChanged={() => setReloadKey((current) => current + 1)}
        />
      ))}
      {companyIds.map((companyId) => (
        <FactsPanel
          key={companyId}
          customerCompanyId={companyId}
          canManage={false}
          canConfirm={access.can(PROSPECTS_FEATURES.factsConfirm)}
          onChanged={() => setReloadKey((current) => current + 1)}
        />
      ))}
    </div>
  )
}
