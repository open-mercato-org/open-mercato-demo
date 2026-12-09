"use client"

import * as React from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { ErrorMessage, LoadingMessage, RecordNotFoundState } from '@open-mercato/ui/backend/detail'
import { InjectionSpot } from '@open-mercato/ui/backend/injection/InjectionSpot'
import { useAppEvent } from '@open-mercato/ui/backend/injection/useAppEvent'
import type { AppEventPayload } from '@open-mercato/shared/modules/widgets/injection'
import { Building2, Compass, ExternalLink, Flag, Radio, Route, UserRound, Users } from 'lucide-react'
import { Avatar } from '@open-mercato/ui/primitives/avatar'
import { Button } from '@open-mercato/ui/primitives/button'
import { CircularProgress } from '@open-mercato/ui/primitives/progress'
import { Tabs, TabsList, TabsTrigger } from '@open-mercato/ui/primitives/tabs'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { PROSPECTS_FEATURES } from '../data/constants'
import extensionPoints, { type CompanyDetailInjectionContext, type ProspectWorkspaceInjectionContext } from '../extension-points'
import { resolveCompanyPrimaryAction, resolveProspectAction, type ProspectActionInput } from '../lib/primaryAction'
import { fetchProspectsList, loadStrategyOptions, loadTeam, loadUserLabels } from './api'
import { BandChip, NextActionLabel, OutreachStateChip, ResearchStatusChip } from './badges'
import { FactsPanel } from './FactsPanel'
import { NextStepCallout } from './NextStepCallout'
import { PrimaryActionButton } from './PrimaryActionButton'
import { ProspectCard } from './ProspectCard'
import { ProspectManageActions } from './ProspectManageActions'
import { ScoreCard } from './ScoreCard'
import { SeatsPanel } from './SeatsPanel'
import { StorySection } from './StorySection'
import { useProspectsAccess } from './useProspectsAccess'
import type { FactItem, ProfileItem, ProspectItem, SeatItem, StrategyOption, TeamMember } from './types'

const LIVE_RELOAD_DEBOUNCE_MS = 500
const AWAITING_RESEARCH_STATUSES = new Set(['pending', 'researching'])
const SECTION_IDS = {
  seats: 'prospects-section-seats',
  facts: 'prospects-section-facts',
  outreach: 'prospects-section-outreach',
  score: 'prospects-section-score',
  details: 'prospects-section-details',
} as const

function prospectAnchorId(prospectId: string): string {
  return `prospect-${prospectId}`
}

function scrollToAnchor(anchorId: string) {
  if (typeof window === 'undefined') return
  window.requestAnimationFrame(() => {
    document.getElementById(anchorId)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

function toActionInput(prospect: ProspectItem): ProspectActionInput {
  return {
    id: prospect.id,
    outreachState: prospect.outreachState,
    score: prospect.weightedScore,
    nextAction: prospect.nextAction,
    outreach: prospect._outreach,
  }
}

function DetailRow({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <dt className="flex shrink-0 items-center gap-2 text-sm text-muted-foreground">
        <span aria-hidden="true">{icon}</span>
        {label}
      </dt>
      <dd className="min-w-0 truncate text-right text-sm font-medium">{children}</dd>
    </div>
  )
}

function UserValue({ name }: { name: string }) {
  return (
    <span className="inline-flex max-w-full items-center gap-2">
      <Avatar label={name} size="xs" />
      <span className="truncate">{name}</span>
    </span>
  )
}

function eventCompanyId(event: AppEventPayload): string | null {
  const payload = event.payload ?? {}
  const candidate = payload.customerCompanyId ?? payload.companyId
  return typeof candidate === 'string' ? candidate : null
}

function collectUserIds(prospects: ProspectItem[]): string[] {
  const ids = new Set<string>()
  for (const prospect of prospects) {
    if (prospect.ownerUserId) ids.add(prospect.ownerUserId)
    if (prospect.operatorUserId) ids.add(prospect.operatorUserId)
    if (prospect.introUserId) ids.add(prospect.introUserId)
    const best = prospect.breakdown?.bestConnection?.userId
    if (best) ids.add(best)
  }
  return Array.from(ids)
}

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
  const [profileReloadKey, setProfileReloadKey] = React.useState(0)
  const [extraUsers, setExtraUsers] = React.useState<TeamMember[]>([])
  const [pendingFactCount, setPendingFactCount] = React.useState(0)
  const [expandedId, setExpandedId] = React.useState<string | null | undefined>(undefined)
  const reload = React.useCallback(() => setReloadKey((current) => current + 1), [])
  const liveTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleLiveEvent = React.useCallback(
    (event: AppEventPayload) => {
      const eventCompany = eventCompanyId(event)
      if (eventCompany && companyId && eventCompany !== companyId) return
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current)
      liveTimerRef.current = setTimeout(() => {
        liveTimerRef.current = null
        setReloadKey((current) => current + 1)
        setProfileReloadKey((current) => current + 1)
      }, LIVE_RELOAD_DEBOUNCE_MS)
    },
    [companyId],
  )

  React.useEffect(
    () => () => {
      if (liveTimerRef.current) clearTimeout(liveTimerRef.current)
    },
    [],
  )

  useAppEvent('prospects.*', handleLiveEvent, [handleLiveEvent])
  useAppEvent('bizdev_agents.pipeline.updated', handleLiveEvent, [handleLiveEvent])
  useAppEvent('outreach.*', handleLiveEvent, [handleLiveEvent])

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
  }, [companyId, profileReloadKey])

  React.useEffect(() => {
    if (!companyId || !strategyId) return
    let cancelled = false
    Promise.all([
      fetchProspectsList<ProspectItem>('/prospects', { customerCompanyId: companyId, strategyId, pageSize: '10' }),
      fetchProspectsList<SeatItem>('/seats', { customerCompanyId: companyId, strategyId, pageSize: '10' }),
      fetchProspectsList<FactItem>('/facts', { customerCompanyId: companyId, status: 'likely', pageSize: '1' }).catch(() => null),
    ])
      .then(([prospectList, seatList, likelyFacts]) => {
        if (cancelled) return
        setProspects(prospectList.items)
        setSeats(seatList.items)
        setPendingFactCount(likelyFacts?.total ?? 0)
      })
      .catch(() => {
        if (!cancelled) setProspects([])
      })
    return () => {
      cancelled = true
    }
  }, [companyId, reloadKey, strategyId])

  const missingUserIds = React.useMemo(() => {
    const known = new Set([...team, ...extraUsers].map((member) => member.id))
    return collectUserIds(prospects).filter((id) => !known.has(id))
  }, [extraUsers, prospects, team])

  React.useEffect(() => {
    if (missingUserIds.length === 0) return
    let cancelled = false
    loadUserLabels(missingUserIds).then((users) => {
      if (cancelled || users.length === 0) return
      setExtraUsers((current) => {
        const seen = new Set(current.map((member) => member.id))
        return [...current, ...users.filter((member) => !seen.has(member.id))]
      })
    })
    return () => {
      cancelled = true
    }
  }, [missingUserIds])

  const labelTeam = React.useMemo(() => [...team, ...extraUsers], [extraUsers, team])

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
  const teamNames = new Map(labelTeam.map((member) => [member.id, member.name || member.email || member.id]))
  const champion = seats.find((seat) => seat.role === 'champion') ?? seats.find((seat) => seat.rank === 1) ?? null
  const topProspect = prospects.reduce<ProspectItem | null>(
    (best, prospect) => (prospect.weightedScore !== null && (best?.weightedScore ?? -1) < prospect.weightedScore ? prospect : best),
    null,
  )
  const awaitingResearch = profile ? AWAITING_RESEARCH_STATUSES.has(profile.researchStatus) : false
  const injectionContext: CompanyDetailInjectionContext = { companyId, strategyId }
  const primaryAction = resolveCompanyPrimaryAction({
    prospects: prospects.map(toActionInput),
    pendingFactCount,
    awaitingResearch,
  })
  const focusProspect = primaryAction.prospectId ? prospects.find((prospect) => prospect.id === primaryAction.prospectId) ?? null : null
  const activeProspectId = expandedId === undefined ? focusProspect?.id ?? topProspect?.id ?? prospects[0]?.id ?? null : expandedId
  const personLabel = (prospect: ProspectItem): string => {
    const seat = seatByPerson.get(prospect.customerPersonId)
    return seat?.personName || seat?.seatTitle || t('prospects.companyDetail.contact', 'Contact')
  }
  const prospectSubtitle = (prospect: ProspectItem): string | null => {
    const seat = seatByPerson.get(prospect.customerPersonId)
    if (!seat) return null
    const parts = [`#${seat.rank}`]
    if (seat.personName && seat.seatTitle) parts.push(seat.seatTitle)
    return parts.join(' · ')
  }
  const focusOnProspect = (prospectId: string) => {
    setExpandedId(prospectId)
    scrollToAnchor(prospectAnchorId(prospectId))
  }
  const runPrimaryAction = () => {
    if (primaryAction.kind === 'confirm_facts') {
      scrollToAnchor(SECTION_IDS.facts)
      return
    }
    if (primaryAction.prospectId) {
      focusOnProspect(primaryAction.prospectId)
      return
    }
    scrollToAnchor(SECTION_IDS.seats)
  }
  const workspaceContext = (prospect: ProspectItem): ProspectWorkspaceInjectionContext => ({
    prospectId: prospect.id,
    customerCompanyId: companyId,
    strategyId,
    surface: 'company-detail',
    onChanged: reload,
  })

  const contextProspect =
    prospects.find((prospect) => prospect.id === activeProspectId) ?? focusProspect ?? topProspect ?? prospects[0] ?? null
  const unknownUser = t('prospects.card.unknownUser', 'Team member')
  const userName = (userId: string | null): string | null => (userId ? teamNames.get(userId) ?? unknownUser : null)
  const heroScore = topProspect?.weightedScore ?? null
  const championName = champion ? champion.personName || champion.seatTitle || t('prospects.companyDetail.contact', 'Contact') : null
  const companyName = profile?.companyName ?? t('prospects.companyDetail.title', 'Target company')

  return (
    <div className="space-y-6" data-testid="prospects-company-detail">
      <section className="space-y-4 rounded-xl border border-border bg-card p-5" data-testid="prospects-company-summary">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex min-w-0 flex-1 items-start gap-4">
            <CircularProgress
              value={heroScore ?? 0}
              max={100}
              size={72}
              tone={heroScore === null ? 'muted' : 'accent'}
              showValue
              className="shrink-0"
              ariaLabel={t('prospects.companyDetail.heroScore', 'Score {score}', { score: heroScore ?? '—' })}
            >
              <span className="flex flex-col items-center leading-none">
                <span className="text-xl font-semibold tabular-nums">{heroScore ?? '—'}</span>
                <span className="mt-1 text-xs font-normal text-muted-foreground">{t('prospects.companyDetail.scoreLabel', 'score')}</span>
              </span>
            </CircularProgress>
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-semibold leading-tight">{companyName}</h1>
                {profile ? <ResearchStatusChip status={profile.researchStatus} /> : null}
              </div>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm" data-testid="prospects-company-hero">
                {topProspect ? (
                  <>
                    <BandChip band={topProspect.band} />
                    <span className="sr-only">
                      {t('prospects.companyDetail.heroScore', 'Score {score}', { score: topProspect.weightedScore ?? '—' })}
                    </span>
                  </>
                ) : (
                  <span className="text-muted-foreground">
                    {awaitingResearch
                      ? t('prospects.score.awaitingResearch', 'Scoring after research…')
                      : t('prospects.band.unscored', 'Not scored')}
                  </span>
                )}
                {championName ? (
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <Avatar label={championName} size="xs" />
                    {t('prospects.companyDetail.heroChampion', 'Champion: {name}', { name: championName })}
                  </span>
                ) : (
                  <span className="text-muted-foreground">{t('prospects.companyDetail.heroNoChampion', 'No champion yet')}</span>
                )}
                {profile?.domain ? (
                  <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                    <Compass className="size-3.5" aria-hidden />
                    {profile.domain}
                  </span>
                ) : null}
              </div>
              {profile?.discoveryReason ? (
                <p className="max-w-3xl text-sm text-muted-foreground">
                  <span className="font-medium text-foreground">{t('prospects.companyDetail.whyFits', 'Why it fits:')}</span> {profile.discoveryReason}
                </p>
              ) : null}
            </div>
          </div>
          <Button asChild variant="outline" size="sm" className="shrink-0 self-start">
            <Link href={`/backend/customers/companies-v2/${companyId}`}>
              <ExternalLink className="size-4" aria-hidden />
              {t('prospects.companies.actions.openCrm', 'Open in CRM')}
            </Link>
          </Button>
        </div>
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
        <NextStepCallout
          kind={primaryAction.kind}
          personName={focusProspect ? personLabel(focusProspect) : null}
          pendingFactCount={pendingFactCount}
          nextAction={focusProspect?.nextAction ?? null}
          introName={focusProspect?.introUserId ? teamNames.get(focusProspect.introUserId) ?? null : null}
          onAction={runPrimaryAction}
        />
      </section>
      <div className="grid items-start gap-6 xl:grid-cols-3">
        <div className="min-w-0 space-y-6 xl:col-span-2">
          {strategyId ? (
            <StorySection
              id={SECTION_IDS.seats}
              step={1}
              title={t('prospects.companyDetail.sections.seats', 'Who to talk to')}
              description={t('prospects.companyDetail.sections.seatsHint', 'The champion and the seats around them, ranked by the strategy.')}
            >
              <SeatsPanel
                refreshSignal={reloadKey}
                customerCompanyId={companyId}
                strategyId={strategyId}
                canManage={access.can(PROSPECTS_FEATURES.seatsManage)}
                onChanged={reload}
                embedded
              />
            </StorySection>
          ) : null}
          <StorySection
            id={SECTION_IDS.outreach}
            step={strategyId ? 2 : 1}
            title={t('prospects.companyDetail.sections.outreach', 'Outreach')}
            description={t('prospects.companyDetail.sections.outreachHint', 'Approve the agent draft, send it yourself and log every touch, all on this page.')}
          >
            {prospects.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t('prospects.companyDetail.noProspects', 'Add a seat to create a prospect.')}</p>
            ) : (
              <div className="space-y-3">
                {prospects.map((prospect) => {
                  const expanded = prospect.id === activeProspectId
                  const actionKind = resolveProspectAction(toActionInput(prospect))
                  return (
                    <ProspectCard
                      key={prospect.id}
                      variant="compact"
                      anchorId={prospectAnchorId(prospect.id)}
                      prospect={prospect}
                      access={access}
                      team={labelTeam}
                      strategyName={strategyNames.get(prospect.strategyId) ?? null}
                      awaitingResearch={awaitingResearch}
                      expanded={expanded}
                      onToggle={() => setExpandedId(expanded ? null : prospect.id)}
                      avatarLabel={personLabel(prospect)}
                      primaryAction={
                        expanded ? null : (
                          <PrimaryActionButton
                            kind={actionKind}
                            nextAction={prospect.nextAction}
                            introName={prospect.introUserId ? teamNames.get(prospect.introUserId) ?? null : null}
                            onClick={() => focusOnProspect(prospect.id)}
                          />
                        )
                      }
                      title={
                        <Link className="hover:underline" href={`/backend/customers/people-v2/${prospect.customerPersonId}`}>
                          {personLabel(prospect)}
                        </Link>
                      }
                      subtitle={prospectSubtitle(prospect)}
                      onChanged={reload}
                    >
                      <InjectionSpot spotId={extensionPoints.hosts.prospectWorkspace.spotId} context={workspaceContext(prospect)} />
                    </ProspectCard>
                  )
                })}
              </div>
            )}
          </StorySection>
        </div>
        <div className="min-w-0 space-y-6">
          <InjectionSpot spotId={extensionPoints.hosts.companyDetailActivity.spotId} context={injectionContext} data={profile} />
          <StorySection
            id={SECTION_IDS.details}
            title={t('prospects.companyDetail.sections.details', 'Owner & status')}
            description={
              contextProspect
                ? t('prospects.companyDetail.sections.detailsFor', 'For {name}', { name: personLabel(contextProspect) })
                : undefined
            }
          >
            <dl className="divide-y divide-border">
              {contextProspect ? (
                <>
                  <DetailRow icon={<UserRound className="size-4" />} label={t('prospects.companyDetail.fields.owner', 'Owner')}>
                    {userName(contextProspect.ownerUserId) ? (
                      <UserValue name={userName(contextProspect.ownerUserId) ?? ''} />
                    ) : (
                      <span className="text-muted-foreground">{t('prospects.card.noOwner', 'Unassigned')}</span>
                    )}
                  </DetailRow>
                  {contextProspect.operatorUserId ? (
                    <DetailRow icon={<Users className="size-4" />} label={t('prospects.companyDetail.fields.operator', 'Operator')}>
                      <UserValue name={userName(contextProspect.operatorUserId) ?? ''} />
                    </DetailRow>
                  ) : null}
                  <DetailRow icon={<Radio className="size-4" />} label={t('prospects.companyDetail.fields.status', 'Outreach')}>
                    <OutreachStateChip state={contextProspect.outreachState} />
                  </DetailRow>
                  <DetailRow icon={<Flag className="size-4" />} label={t('prospects.score.nextAction', 'Next action')}>
                    <NextActionLabel
                      action={contextProspect.nextAction}
                      introName={contextProspect.introUserId ? teamNames.get(contextProspect.introUserId) ?? null : null}
                    />
                  </DetailRow>
                  <DetailRow icon={<Route className="size-4" />} label={t('prospects.companyDetail.fields.strategy', 'Strategy')}>
                    {strategyNames.get(contextProspect.strategyId) ?? t('prospects.card.unknownStrategy', 'Strategy')}
                  </DetailRow>
                  <DetailRow icon={<UserRound className="size-4" />} label={t('prospects.companyDetail.fields.person', 'Person')}>
                    <Link className="text-primary hover:underline" href={`/backend/customers/people-v2/${contextProspect.customerPersonId}`}>
                      {t('prospects.workList.actions.openPerson', 'Open person')}
                    </Link>
                  </DetailRow>
                </>
              ) : null}
              <DetailRow icon={<Building2 className="size-4" />} label={t('prospects.companyDetail.fields.company', 'Company')}>
                <Link className="text-primary hover:underline" href={`/backend/customers/companies-v2/${companyId}`}>
                  {t('prospects.companies.actions.openCrm', 'Open in CRM')}
                </Link>
              </DetailRow>
            </dl>
            {contextProspect ? (
              <ProspectManageActions
                key={contextProspect.id}
                prospect={contextProspect}
                access={access}
                onChanged={reload}
                className="mt-3 border-t border-border pt-3"
              />
            ) : null}
          </StorySection>
          {contextProspect ? (
            <StorySection
              id={SECTION_IDS.score}
              title={t('prospects.companyDetail.sections.score', 'Score breakdown')}
              description={t('prospects.companyDetail.sections.detailsFor', 'For {name}', { name: personLabel(contextProspect) })}
            >
              <ScoreCard
                layout="stack"
                fit={contextProspect.fitScore}
                warmth={contextProspect.warmthScore}
                timing={contextProspect.timingScore}
                weighted={contextProspect.weightedScore}
                band={contextProspect.band}
                nextAction={contextProspect.nextAction}
                breakdown={contextProspect.breakdown}
                introName={contextProspect.introUserId ? teamNames.get(contextProspect.introUserId) ?? null : null}
                bestConnectionName={
                  contextProspect.breakdown?.bestConnection ? teamNames.get(contextProspect.breakdown.bestConnection.userId) ?? null : null
                }
                awaitingResearch={awaitingResearch}
              />
            </StorySection>
          ) : null}
          <StorySection
            id={SECTION_IDS.facts}
            title={t('prospects.companyDetail.sections.facts', 'What we know')}
            description={t('prospects.companyDetail.sections.factsHint', 'Sourced facts from research. Confirmed facts can be used in drafts.')}
            aside={
              pendingFactCount > 0 ? (
                <span className="text-xs font-medium text-status-warning-text" data-testid="prospects-pending-facts">
                  {t('prospects.companyDetail.pendingFacts', '{count} to confirm', { count: pendingFactCount })}
                </span>
              ) : null
            }
          >
            <FactsPanel
              refreshSignal={reloadKey}
              customerCompanyId={companyId}
              strategyId={strategyId}
              canManage={access.can(PROSPECTS_FEATURES.factsManage)}
              canConfirm={access.can(PROSPECTS_FEATURES.factsConfirm)}
              onChanged={reload}
              embedded
            />
          </StorySection>
        </div>
      </div>
    </div>
  )
}

export default CompanyProspectDetail
