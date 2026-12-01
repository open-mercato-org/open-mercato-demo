"use client"

import * as React from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { Button } from '@open-mercato/ui/primitives/button'
import { Tabs, TabsList, TabsTrigger } from '@open-mercato/ui/primitives/tabs'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { PROSPECTS_FEATURES } from '../data/constants'
import { fetchProspectsList, loadStrategyOptions, loadTeam } from './api'
import { FactsPanel } from './FactsPanel'
import { ProspectCard } from './ProspectCard'
import { SeatsPanel } from './SeatsPanel'
import { useProspectsAccess } from './useProspectsAccess'
import type { ProfileItem, ProspectItem, SeatItem, StrategyOption, TeamMember } from './types'

export function CompanyProspectDetail({ companyId }: { companyId: string | null }) {
  const t = useT()
  const searchParams = useSearchParams()
  const access = useProspectsAccess()
  const [profiles, setProfiles] = React.useState<ProfileItem[]>([])
  const [strategies, setStrategies] = React.useState<StrategyOption[]>([])
  const [team, setTeam] = React.useState<TeamMember[]>([])
  const [prospects, setProspects] = React.useState<ProspectItem[]>([])
  const [seats, setSeats] = React.useState<SeatItem[]>([])
  const [strategyId, setStrategyId] = React.useState<string | null>(searchParams?.get('strategyId') ?? null)
  const [state, setState] = React.useState<'loading' | 'ready' | 'notFound' | 'error'>('loading')
  const [reloadKey, setReloadKey] = React.useState(0)
  const reload = React.useCallback(() => setReloadKey((current) => current + 1), [])

  React.useEffect(() => {
    if (!companyId) {
      setState('notFound')
      return
    }
    let cancelled = false
    Promise.all([
      fetchProspectsList<ProfileItem>('/companies', { customerCompanyId: companyId, pageSize: '50' }),
      loadStrategyOptions(),
      loadTeam(),
    ])
      .then(([profileList, strategyOptions, members]) => {
        if (cancelled) return
        setProfiles(profileList.items)
        setStrategies(strategyOptions)
        setTeam(members)
        if (profileList.items.length === 0) {
          setState('notFound')
          return
        }
        setStrategyId((current) =>
          current && profileList.items.some((profile) => profile.strategyId === current) ? current : profileList.items[0].strategyId,
        )
        setState('ready')
      })
      .catch(() => {
        if (!cancelled) setState('error')
      })
    return () => {
      cancelled = true
    }
  }, [companyId])

  React.useEffect(() => {
    if (!companyId || !strategyId) return
    let cancelled = false
    Promise.all([
      fetchProspectsList<ProspectItem>('/prospects', { customerCompanyId: companyId, strategyId, pageSize: '10' }),
      fetchProspectsList<SeatItem>('/seats', { customerCompanyId: companyId, strategyId, pageSize: '10' }),
    ])
      .then(([prospectList, seatList]) => {
        if (cancelled) return
        setProspects(prospectList.items)
        setSeats(seatList.items)
      })
      .catch(() => {
        if (!cancelled) setProspects([])
      })
    return () => {
      cancelled = true
    }
  }, [companyId, reloadKey, strategyId])

  if (state === 'loading') return <LoadingMessage label={t('prospects.companyDetail.loading', 'Loading company…')} />
  if (state === 'notFound' || !companyId) {
    return (
      <RecordNotFoundState
        label={t('prospects.companyDetail.notFound', 'This company is not in any strategy.')}
        backHref="/backend/prospects/companies"
        backLabel={t('prospects.companyDetail.back', 'Back to target companies')}
      />
    )
  }
  if (state === 'error') return <ErrorMessage label={t('prospects.companyDetail.error', 'Failed to load the company.')} />

  const profile = profiles.find((entry) => entry.strategyId === strategyId) ?? profiles[0]
  const strategyNames = new Map(strategies.map((strategy) => [strategy.id, strategy.name]))
  const seatByPerson = new Map(seats.map((seat) => [seat.customerPersonId, seat]))

  return (
    <div className="space-y-6" data-testid="prospects-company-detail">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">{profile?.companyName ?? t('prospects.companyDetail.title', 'Target company')}</h1>
          {profile?.discoveryReason ? <p className="text-sm text-muted-foreground">{profile.discoveryReason}</p> : null}
        </div>
        <Button asChild variant="outline">
          <Link href={`/backend/customers/companies-v2/${companyId}`}>{t('prospects.companies.actions.openCrm', 'Open in CRM')}</Link>
        </Button>
      </header>
      {profiles.length > 1 ? (
        <Tabs value={strategyId ?? undefined} onValueChange={(value) => setStrategyId(value)} variant="underline">
          <TabsList aria-label={t('prospects.companyDetail.strategies', 'Strategies')}>
            {profiles.map((entry) => (
              <TabsTrigger key={entry.strategyId} value={entry.strategyId}>
                {strategyNames.get(entry.strategyId) ?? entry.strategyId}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-2">
        <FactsPanel
          customerCompanyId={companyId}
          strategyId={strategyId}
          canManage={access.can(PROSPECTS_FEATURES.factsManage)}
          canConfirm={access.can(PROSPECTS_FEATURES.factsConfirm)}
          onChanged={reload}
        />
        {strategyId ? (
          <SeatsPanel
            customerCompanyId={companyId}
            strategyId={strategyId}
            canManage={access.can(PROSPECTS_FEATURES.seatsManage)}
            onChanged={reload}
          />
        ) : null}
      </div>
      <div className="space-y-3">
        <h2 className="text-lg font-semibold">{t('prospects.companyDetail.prospects', 'Prospects')}</h2>
        {prospects.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('prospects.companyDetail.noProspects', 'Add a seat to create a prospect.')}</p>
        ) : (
          prospects.map((prospect) => {
            const seat = seatByPerson.get(prospect.customerPersonId)
            return (
              <ProspectCard
                key={prospect.id}
                prospect={prospect}
                access={access}
                team={team}
                strategyName={strategyNames.get(prospect.strategyId) ?? null}
                title={
                  <Link className="hover:underline" href={`/backend/customers/people-v2/${prospect.customerPersonId}`}>
                    {seat ? `#${seat.rank} · ${seat.personName ?? ''} · ${seat.seatTitle}` : prospect.customerPersonId}
                  </Link>
                }
                onChanged={reload}
              />
            )
          })
        )}
      </div>
    </div>
  )
}

export default CompanyProspectDetail
