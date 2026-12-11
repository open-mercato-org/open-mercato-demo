"use client"

import * as React from 'react'
import {
  Bot,
  ClipboardList,
  FlaskConical,
  Lock,
  Mail,
  MessageSquareReply,
  Radar,
  Scale,
  Search,
  ShieldCheck,
  UserCheck,
  Workflow,
} from 'lucide-react'
import { Page, PageHeader, PageBody } from '@open-mercato/ui/backend/Page'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { StorySection } from '../../../components/StorySection'
import { ProcessStepCard, type ProcessTone } from '../../../components/home/ProcessStepCard'
import { agentLabel } from '../../../components/labels'

type IconComponent = React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>

type PerformerRef = { kind: 'agent'; agentId: string } | { kind: 'label'; key: string; fallback: string }

type PipelineStep = {
  key: string
  tone: ProcessTone
  icon: IconComponent
  performer: PerformerRef
  title: string
  description: string
  why: string
}

const PERFORMER_COMMAND: PerformerRef = { kind: 'label', key: 'nordis_demo.howItWorks.performers.command', fallback: 'Open Mercato command' }
const PERFORMER_GATE: PerformerRef = { kind: 'label', key: 'nordis_demo.howItWorks.performers.gate', fallback: 'Rule gate' }
const PERFORMER_RULE: PerformerRef = { kind: 'label', key: 'nordis_demo.howItWorks.performers.rule', fallback: 'Deterministic rule' }

const CLAIM_PIPELINE: readonly PipelineStep[] = [
  {
    key: 'intake',
    tone: 'system',
    icon: Mail,
    performer: PERFORMER_COMMAND,
    title: 'Intake',
    description: 'The e-mail becomes a warranty claim and starts the claim handling process.',
    why: 'Every claim follows the same tracked process',
  },
  {
    key: 'analysis',
    tone: 'agent',
    icon: Search,
    performer: { kind: 'agent', agentId: 'claim_researcher' },
    title: 'Analysis',
    description: 'Reads the e-mail in any language, matches product, lot, customer and invoice, reads the datasheet and checks the weather.',
    why: 'Free text needs an agent; the facts come from exact queries',
  },
  {
    key: 'decision',
    tone: 'agent',
    icon: Scale,
    performer: { kind: 'agent', agentId: 'claim_decider' },
    title: 'Decision proposal',
    description: 'Proposes the claim status with its reasons, evidence and confidence.',
    why: 'An assessment based on the evidence',
  },
  {
    key: 'gate',
    tone: 'gate',
    icon: ShieldCheck,
    performer: PERFORMER_GATE,
    title: 'Rule gate R1–R9',
    description: 'Checks the proposal against the company rules and decides who has to approve it.',
    why: 'Hard rules, not the model, decide what may run',
  },
  {
    key: 'review',
    tone: 'human',
    icon: UserCheck,
    performer: { kind: 'label', key: 'nordis_demo.howItWorks.performers.reviewer', fallback: 'Advisor or quality manager' },
    title: 'Human review',
    description: 'Approves, edits or rejects the proposal in one click.',
    why: 'Responsibility stays with people',
  },
  {
    key: 'apply',
    tone: 'agent',
    icon: MessageSquareReply,
    performer: { kind: 'agent', agentId: 'claim_communicator' },
    title: 'Apply and reply',
    description: 'Open Mercato commands apply the decision; the agent drafts the reply in the customer’s language with goodwill or replacement offers.',
    why: 'Changes happen only after approval',
  },
  {
    key: 'closure',
    tone: 'system',
    icon: Lock,
    performer: PERFORMER_RULE,
    title: 'Closure',
    description: 'Closes the claim, or holds it until the quality decision when its lot has an active alert.',
    why: 'Repeatable and auditable',
  },
]

const LOT_PIPELINE: readonly PipelineStep[] = [
  {
    key: 'detect',
    tone: 'system',
    icon: Radar,
    performer: PERFORMER_RULE,
    title: 'Detect the cluster',
    description: 'At least 3 claims on the same lot from at least 2 countries within 30 days open one alert per lot.',
    why: 'Application errors and rejected claims do not count',
  },
  {
    key: 'evidence',
    tone: 'agent',
    icon: Bot,
    performer: { kind: 'agent', agentId: 'lot_quality_researcher' },
    title: 'Summarise the evidence',
    description: 'Collects the claims, countries, symptoms and stock of the lot.',
    why: 'One picture instead of scattered claims',
  },
  {
    key: 'actions',
    tone: 'agent',
    icon: ClipboardList,
    performer: { kind: 'agent', agentId: 'lot_quality_actions' },
    title: 'Propose actions',
    description: 'A lot block in every warehouse, a PL/EN quality summary and a lab task.',
    why: 'Each proposal is separate and reviewable',
  },
  {
    key: 'approve',
    tone: 'human',
    icon: UserCheck,
    performer: { kind: 'label', key: 'nordis_demo.howItWorks.performers.qualityManager', fallback: 'Quality manager' },
    title: 'Quality manager decides',
    description: 'Approves or rejects every proposal on its own.',
    why: 'Blocking stock is a business decision',
  },
  {
    key: 'execute',
    tone: 'system',
    icon: FlaskConical,
    performer: PERFORMER_COMMAND,
    title: 'Execute',
    description: 'Blocks the lot, records the summary and creates the lab task; the linked claims can close afterwards.',
    why: 'Only approved actions run',
  },
]

const GATE_RULES: ReadonlyArray<{ code: string; fallback: string }> = [
  { code: 'R1', fallback: 'R1: accepted without a lot number' },
  { code: 'R2', fallback: 'R2: claim value above 2000 EUR, quality manager approval' },
  { code: 'R3', fallback: 'R3: strategic customer, always human approval' },
  { code: 'R4', fallback: 'R4: confidence below 0.75, technical advisor approval' },
  { code: 'R5', fallback: 'R5: credit note always needs a human' },
  { code: 'R6', fallback: 'R6: goodwill discount above 10%, quality manager approval' },
  { code: 'R7', fallback: 'R7: rejection contradicts the temperature evidence' },
  { code: 'R8', fallback: 'R8: auto-execution allowed' },
  { code: 'R9', fallback: 'R9: active lot quality alert, closure on hold' },
]

type MapColumn = { key: string; tone: ProcessTone; icon: IconComponent; titleKey: string; titleFallback: string; steps: ReadonlyArray<{ key: string; step: string; why: string }> }

const RESPONSIBILITY_MAP: readonly MapColumn[] = [
  {
    key: 'agent',
    tone: 'agent',
    icon: Bot,
    titleKey: 'nordis_demo.howItWorks.performers.agent',
    titleFallback: 'Agent',
    steps: [
      { key: 'readEmail', step: 'Read the e-mail in any language and extract the data', why: 'Unstructured text in many languages' },
      { key: 'datasheet', step: 'Read the application conditions from the datasheet', why: 'A text document' },
      { key: 'proposeStatus', step: 'Propose the claim status', why: 'An assessment based on the evidence' },
      { key: 'reply', step: 'Customer reply and QA summary', why: 'Text in the recipient’s language' },
    ],
  },
  {
    key: 'deterministic',
    tone: 'gate',
    icon: Workflow,
    titleKey: 'nordis_demo.howItWorks.map.deterministic',
    titleFallback: 'Rules, tools and commands',
    steps: [
      { key: 'matchData', step: 'Match product, lot, customer and invoice', why: 'The data must be exact (queries to Open Mercato)' },
      { key: 'weather', step: 'Temperature on the installation day', why: 'A fact, not an opinion (weather mock)' },
      { key: 'gate', step: 'Can the proposal run automatically?', why: 'Hard company rules R1–R9' },
      { key: 'execute', step: 'Change the status, credit note, replacement order, lot block', why: 'Only after approval' },
      { key: 'cluster', step: 'Detect a lot cluster', why: 'Repeatable and auditable' },
    ],
  },
  {
    key: 'human',
    tone: 'human',
    icon: UserCheck,
    titleKey: 'nordis_demo.howItWorks.performers.human',
    titleFallback: 'Person',
    steps: [
      { key: 'approve', step: 'Approve, edit or reject the proposal', why: 'Responsibility stays with the advisor or quality manager' },
    ],
  },
]

const MAP_TONE_CLASSES: Record<ProcessTone, string> = {
  agent: 'text-status-info-icon',
  gate: 'text-status-warning-icon',
  human: 'text-status-success-icon',
  system: 'text-muted-foreground',
}

export default function NordisHowItWorksPage() {
  const t = useT()

  const performerText = (performer: PerformerRef) => {
    if (performer.kind === 'agent') {
      const label = agentLabel(performer.agentId)
      return t(label.key, label.fallback)
    }
    return t(performer.key, performer.fallback)
  }

  const renderPipeline = (scope: 'pipeline' | 'lot', steps: readonly PipelineStep[], testId: string) => (
    <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4" data-testid={testId}>
      {steps.map((step, index) => (
        <ProcessStepCard
          key={step.key}
          testId={`${testId}-${step.key}`}
          step={index + 1}
          tone={step.tone}
          icon={step.icon}
          title={t(`nordis_demo.howItWorks.${scope}.${step.key}.title`, step.title)}
          performer={performerText(step.performer)}
          description={t(`nordis_demo.howItWorks.${scope}.${step.key}.description`, step.description)}
          why={t(`nordis_demo.howItWorks.${scope}.${step.key}.why`, step.why)}
        />
      ))}
    </ol>
  )

  return (
    <Page>
      <PageHeader
        title={t('nordis_demo.howItWorks.title', 'How it works')}
        description={t('nordis_demo.howItWorks.description', 'The language model proposes; Open Mercato decides and executes. This map shows which step is done by an agent and which one is deterministic.')}
      />
      <PageBody>
        <div className="flex flex-col gap-4">
          <StorySection
            testId="nordis-how-it-works-claim-process"
            icon={<Workflow className="size-4" aria-hidden />}
            title={t('nordis_demo.howItWorks.claimProcessTitle', 'Claim handling process')}
            description={t('nordis_demo.howItWorks.claimProcessHint', 'From the customer’s e-mail to a closed claim. Blue steps are agents, amber is the rule gate, green is a person.')}
          >
            {renderPipeline('pipeline', CLAIM_PIPELINE, 'nordis-how-it-works-pipeline')}
          </StorySection>

          <StorySection
            testId="nordis-how-it-works-rules"
            icon={<ShieldCheck className="size-4" aria-hidden />}
            title={t('nordis_demo.howItWorks.rulesTitle', 'Rule gate R1–R9')}
            description={t('nordis_demo.howItWorks.rulesHint', 'Hard company rules checked on every proposal before anything runs.')}
          >
            <ul className="flex flex-wrap gap-2">
              {GATE_RULES.map((rule) => (
                <li
                  key={rule.code}
                  data-testid={`nordis-how-it-works-rule-${rule.code}`}
                  className="rounded-md border border-status-warning-border bg-status-warning-bg px-2.5 py-1 text-xs text-status-warning-text"
                >
                  {t(`nordis_demo.gate.rules.${rule.code}`, rule.fallback)}
                </li>
              ))}
            </ul>
          </StorySection>

          <StorySection
            testId="nordis-how-it-works-lot-process"
            icon={<Radar className="size-4" aria-hidden />}
            title={t('nordis_demo.howItWorks.lotProcessTitle', 'Lot quality alert')}
            description={t('nordis_demo.howItWorks.lotProcessHint', 'A second process that starts on its own when claims cluster on one lot.')}
          >
            {renderPipeline('lot', LOT_PIPELINE, 'nordis-how-it-works-lot-pipeline')}
          </StorySection>

          <StorySection
            testId="nordis-how-it-works"
            icon={<Scale className="size-4" aria-hidden />}
            title={t('nordis_demo.howItWorks.mapTitle', 'Where the agent works, where the rules work')}
          >
            <div className="grid gap-4 md:grid-cols-3">
              {RESPONSIBILITY_MAP.map((column) => {
                const Icon = column.icon
                return (
                  <div key={column.key} className="flex flex-col gap-3" data-testid={`nordis-how-it-works-map-${column.key}`}>
                    <div className="flex items-center gap-2">
                      <Icon className={`size-4 ${MAP_TONE_CLASSES[column.tone]}`} aria-hidden />
                      <h3 className="text-sm font-semibold">{t(column.titleKey, column.titleFallback)}</h3>
                    </div>
                    <ul className="flex flex-col gap-2">
                      {column.steps.map((step) => (
                        <li key={step.key} className="rounded-md border border-border px-3 py-2">
                          <p className="text-sm">{t(`nordis_demo.howItWorks.steps.${step.key}.step`, step.step)}</p>
                          <p className="text-xs text-muted-foreground">{t(`nordis_demo.howItWorks.steps.${step.key}.why`, step.why)}</p>
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
            </div>
          </StorySection>
        </div>
      </PageBody>
    </Page>
  )
}
