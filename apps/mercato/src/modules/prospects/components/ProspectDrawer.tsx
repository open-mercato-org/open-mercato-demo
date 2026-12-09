"use client"

import * as React from 'react'
import Link from 'next/link'
import { Building2 } from 'lucide-react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { InjectionSpot } from '@open-mercato/ui/backend/injection/InjectionSpot'
import { Button } from '@open-mercato/ui/primitives/button'
import {
  Drawer,
  DrawerBody,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from '@open-mercato/ui/primitives/drawer'
import extensionPoints, { type ProspectWorkspaceInjectionContext } from '../extension-points'
import { BandChip, NextActionLabel, OutreachStateChip } from './badges'
import type { WorkListProspectRow } from './types'

type ProspectDrawerProps = {
  row: WorkListProspectRow | null
  strategyName: string | null
  introName: string | null
  bestConnectionName: string | null
  onClose: () => void
  onChanged: () => void
}

export function ProspectDrawer({ row, strategyName, introName, bestConnectionName, onClose, onChanged }: ProspectDrawerProps) {
  const t = useT()
  const context = React.useMemo<ProspectWorkspaceInjectionContext | null>(
    () =>
      row
        ? { prospectId: row.id, customerCompanyId: row.customerCompanyId, strategyId: row.strategyId, surface: 'work-list', onChanged }
        : null,
    [onChanged, row],
  )
  const seatLine = row ? [row.seatRank ? `#${row.seatRank}` : null, row.seatTitle].filter(Boolean).join(' · ') : ''
  return (
    <Drawer open={row !== null} onOpenChange={(open) => (open ? undefined : onClose())}>
      <DrawerContent className="max-w-2xl" closeAriaLabel={t('prospects.drawer.close', 'Close')} data-testid="prospects-work-list-drawer">
        {row && context ? (
          <>
            <DrawerHeader>
              <DrawerTitle>{row.personName ?? t('prospects.companyDetail.contact', 'Contact')}</DrawerTitle>
              <DrawerDescription>
                {[seatLine, row.companyName, strategyName].filter((part) => part && part.length > 0).join(' · ')}
              </DrawerDescription>
            </DrawerHeader>
            <DrawerBody className="space-y-4">
              <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="prospects-drawer-summary">
                <BandChip band={row.band} />
                <span className="font-semibold tabular-nums">{row.score ?? '—'}</span>
                <OutreachStateChip state={row.outreachState} />
                <span className="text-muted-foreground">
                  {t('prospects.score.nextAction', 'Next action')}: <NextActionLabel action={row.nextAction} introName={introName} />
                </span>
              </div>
              {bestConnectionName ? (
                <p className="text-sm text-muted-foreground">
                  {t('prospects.warmth.knownBy', '{name} knows them (connections import)', { name: bestConnectionName })}
                </p>
              ) : null}
              <InjectionSpot spotId={extensionPoints.hosts.prospectWorkspace.spotId} context={context} />
            </DrawerBody>
            <DrawerFooter>
              <Button asChild variant="outline">
                <Link href={`/backend/customers/people-v2/${row.customerPersonId}`}>{t('prospects.workList.actions.openPerson', 'Open person')}</Link>
              </Button>
              <Button asChild>
                <Link href={`/backend/prospects/companies/${row.customerCompanyId}?strategyId=${row.strategyId}`}>
                  <Building2 className="size-4" aria-hidden />
                  {t('prospects.workList.actions.openCompany', 'Open company')}
                </Link>
              </Button>
            </DrawerFooter>
          </>
        ) : null}
      </DrawerContent>
    </Drawer>
  )
}
