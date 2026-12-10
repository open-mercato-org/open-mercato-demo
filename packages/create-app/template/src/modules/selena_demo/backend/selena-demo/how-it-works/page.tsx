"use client"

import * as React from 'react'
import { Page, PageHeader, PageBody } from '@open-mercato/ui/backend/Page'
import { Card, CardContent, CardHeader, CardTitle } from '@open-mercato/ui/primitives/card'
import { Badge, type BadgeVariant } from '@open-mercato/ui/primitives/badge'
import { useT } from '@open-mercato/shared/lib/i18n/context'

type Performer = 'agent' | 'tool' | 'gate' | 'command' | 'rule' | 'human'

const PERFORMER_VARIANT: Record<Performer, BadgeVariant> = {
  agent: 'info',
  tool: 'neutral',
  gate: 'warning',
  command: 'success',
  rule: 'warning',
  human: 'brand',
}

const STEPS: ReadonlyArray<{ key: string; performer: Performer }> = [
  { key: 'readEmail', performer: 'agent' },
  { key: 'matchData', performer: 'tool' },
  { key: 'datasheet', performer: 'agent' },
  { key: 'weather', performer: 'tool' },
  { key: 'proposeStatus', performer: 'agent' },
  { key: 'gate', performer: 'gate' },
  { key: 'approve', performer: 'human' },
  { key: 'execute', performer: 'command' },
  { key: 'cluster', performer: 'rule' },
  { key: 'reply', performer: 'agent' },
]

export default function SelenaHowItWorksPage() {
  const t = useT()
  return (
    <Page>
      <PageHeader
        title={t('selena_demo.howItWorks.title', 'How it works')}
        description={t('selena_demo.howItWorks.description', 'The language model proposes; Open Mercato decides and executes. This map shows which step is done by an agent and which one is deterministic.')}
      />
      <PageBody>
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">{t('selena_demo.howItWorks.mapTitle', 'Where the agent works, where the rules work')}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="overflow-x-auto">
                <table className="w-full text-sm" data-testid="selena-how-it-works">
                  <thead>
                    <tr className="border-b border-border text-left text-muted-foreground">
                      <th className="py-2 pr-4 font-medium">{t('selena_demo.howItWorks.columns.step', 'Step')}</th>
                      <th className="py-2 pr-4 font-medium">{t('selena_demo.howItWorks.columns.performer', 'Who does it')}</th>
                      <th className="py-2 font-medium">{t('selena_demo.howItWorks.columns.why', 'Why')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {STEPS.map((step) => (
                      <tr key={step.key} className="border-b border-border last:border-b-0">
                        <td className="py-2 pr-4">{t(`selena_demo.howItWorks.steps.${step.key}.step`, step.key)}</td>
                        <td className="py-2 pr-4">
                          <Badge variant={PERFORMER_VARIANT[step.performer]}>
                            {t(`selena_demo.howItWorks.performers.${step.performer}`, step.performer)}
                          </Badge>
                        </td>
                        <td className="py-2 text-muted-foreground">{t(`selena_demo.howItWorks.steps.${step.key}.why`, '')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('selena_demo.howItWorks.claimProcessTitle', 'Claim handling process')}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                {t('selena_demo.howItWorks.claimProcessBody', 'Intake → Analysis (researcher) → Proposal (decider) → Decision (rule gate R1–R9, then a person when required) → Communication (reply and remedy proposals, R5/R6) → Closure (waits for the QA decision when the lot has an active alert).')}
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t('selena_demo.howItWorks.lotProcessTitle', 'Lot quality alert')}</CardTitle>
              </CardHeader>
              <CardContent className="text-sm text-muted-foreground">
                {t('selena_demo.howItWorks.lotProcessBody', 'At least 3 claims on the same lot from at least 2 countries within 30 days (excluding application errors and rejections) open one alert per lot. Agents summarise the evidence and propose a lot block in every warehouse, a PL/EN quality summary and a lab task. The quality manager approves each proposal separately.')}
              </CardContent>
            </Card>
          </div>
        </div>
      </PageBody>
    </Page>
  )
}
