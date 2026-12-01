import type { EntityManager } from '@mikro-orm/postgresql'
import { findOneWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { BizdevHook, BizdevStrategy, BizdevStrategyVersion } from '../data/entities'
import type {
  ConditionNode,
  HookChannel,
  HookStatus,
  PublishedFigure,
  StrategyVersionContent,
} from '../data/validators'
import { computeContentHash } from './canonicalHash'
import type { PlaybookScope } from './repository'
import { toThresholdColumn } from './serialization'
import { normalizeVersionContent } from './versionContent'

export const DEMO_STRATEGY_NAME = 'Mid-market logistics — DACH & PL'

export const DEMO_STRATEGY_CONTENT: StrategyVersionContent = normalizeVersionContent({
  segment: 'Mid-market logistics, freight forwarding and 3PL companies in DACH and Poland that run their own dispatch and carrier networks.',
  industries: ['logistics', 'freight forwarding', '3pl'],
  sizeMin: 200,
  sizeMax: 2000,
  geographies: ['DE', 'AT', 'CH', 'PL'],
  targetSeats: [
    { title: 'COO', seniority: 'c_level', department: 'operations', priority: 1 },
    { title: 'Head of Operations', seniority: 'head', department: 'operations', priority: 2 },
    { title: 'CTO', seniority: 'c_level', department: 'technology', priority: 3 },
  ],
  triggers: [
    { key: 'trigger:new_coo', label: 'New COO hired', maxAgeDays: 120 },
    { key: 'trigger:new_cto', label: 'New CTO hired', maxAgeDays: 120 },
    { key: 'trigger:fleet_expansion', label: 'Fleet expansion announced', maxAgeDays: 180 },
    { key: 'trigger:funding_round', label: 'Funding round', maxAgeDays: 180 },
  ],
  weights: { fit: 40, warmth: 30, timing: 30 },
  bandThresholds: { hot: 70, warm: 45 },
  confidenceThreshold: 0.7,
})

export type SeedHook = {
  title: string
  status: HookStatus
  strategyScoped: boolean
  caseSummary: string
  publishedCaseUrl: string | null
  publishedFigures: PublishedFigure[]
  messageTemplate: string
  channels: HookChannel[]
  useWhen: ConditionNode
  dontUseWhen: ConditionNode
  priority: number
}

const TARGET_INDUSTRIES = ['logistics', 'freight forwarding', '3pl']

function recentTrigger(key: string, maxAgeDays: number): ConditionNode {
  return {
    operator: 'AND',
    rules: [
      { field: 'triggerKeys', operator: 'CONTAINS', value: key },
      { field: `triggers.${key}.ageDays`, operator: '<=', value: maxAgeDays },
    ],
  }
}

export const DEMO_HOOKS: SeedHook[] = [
  {
    title: 'Dispatch automation',
    status: 'live',
    strategyScoped: true,
    caseSummary:
      'A fictional regional carrier with about 600 employees replaced spreadsheet-based dispatch planning with rule-based route assignment. Planners now review proposals instead of building every plan by hand.',
    publishedCaseUrl: 'https://example.com/cases/dispatch-automation',
    publishedFigures: [{ key: 'dispatch_time', label: 'Dispatch planning time', value: '-32', unit: '%' }],
    messageTemplate:
      'Hi {{person.firstName}}, a mid-size carrier cut dispatch planning time by {{figure.dispatch_time}} after automating route assignment. With the changes at {{company.name}}, would a short walkthrough of how they did it be useful?',
    channels: ['linkedin_dm', 'email'],
    useWhen: {
      operator: 'AND',
      rules: [
        { field: 'company.industry', operator: 'IN', value: TARGET_INDUSTRIES },
        { field: 'company.headcount', operator: '>=', value: 200 },
        {
          operator: 'OR',
          rules: [recentTrigger('trigger_new_coo', 120), recentTrigger('trigger_fleet_expansion', 180)],
        },
      ],
    },
    dontUseWhen: {
      operator: 'OR',
      rules: [{ field: 'company.isCustomer', operator: '=', value: true }],
    },
    priority: 30,
  },
  {
    title: 'Carrier onboarding portal',
    status: 'live',
    strategyScoped: true,
    caseSummary:
      'A fictional freight forwarder moved subcontractor onboarding from e-mail threads to a self-service portal with document checks, so new carriers can take loads within days.',
    publishedCaseUrl: 'https://example.com/cases/carrier-onboarding-portal',
    publishedFigures: [
      { key: 'onboarding_before', label: 'Carrier onboarding before', value: '9', unit: 'days' },
      { key: 'onboarding_after', label: 'Carrier onboarding after', value: '2', unit: 'days' },
    ],
    messageTemplate:
      'Hi {{person.firstName}}, we helped a forwarder cut carrier onboarding from {{figure.onboarding_before}} to {{figure.onboarding_after}} with a self-service portal. Open to comparing notes?',
    channels: ['linkedin_connection_note', 'linkedin_dm', 'email'],
    useWhen: {
      operator: 'AND',
      rules: [
        { field: 'company.industry', operator: 'IN', value: ['freight forwarding', '3pl'] },
        { field: 'person.seat', operator: 'IN', value: ['COO', 'Head of Operations'] },
      ],
    },
    dontUseWhen: {
      operator: 'OR',
      rules: [
        { field: 'company.headcount', operator: '>', value: 2000 },
        { field: 'company.isCustomer', operator: '=', value: true },
      ],
    },
    priority: 20,
  },
  {
    title: 'Customs document extraction',
    status: 'live',
    strategyScoped: true,
    caseSummary:
      'A fictional customs broker automated data extraction from invoices, packing lists and transit documents, with a person checking only low-confidence fields.',
    publishedCaseUrl: 'https://example.com/cases/customs-document-extraction',
    publishedFigures: [{ key: 'documents_per_month', label: 'Documents processed per month', value: '14,000', unit: 'documents' }],
    messageTemplate:
      'Hi {{person.firstName}}, one customs team now processes {{figure.documents_per_month}} a month with automated extraction and a person checking only the doubtful fields. Would that be relevant for {{company.name}}?',
    channels: ['linkedin_dm', 'email'],
    useWhen: {
      operator: 'AND',
      rules: [
        { field: 'company.country', operator: 'IN', value: ['DE', 'AT', 'CH', 'PL'] },
        { field: 'factKeys', operator: 'CONTAINS', value: 'customs_brokerage' },
      ],
    },
    dontUseWhen: {
      operator: 'OR',
      rules: [{ field: 'person.warmthLevel', operator: '=', value: 'cold' }],
    },
    priority: 10,
  },
  {
    title: 'Warehouse slotting optimisation',
    status: 'draft',
    strategyScoped: false,
    caseSummary:
      'A fictional 3PL re-slotted fast-moving SKUs using order history. The case is still being written up, so it is not yet usable in messages.',
    publishedCaseUrl: null,
    publishedFigures: [{ key: 'pick_rate', label: 'Pick rate', value: '+18', unit: '%' }],
    messageTemplate:
      'Hi {{person.firstName}}, a 3PL raised its pick rate by {{figure.pick_rate}} by re-slotting fast movers. Worth a look for {{company.name}}?',
    channels: ['linkedin_dm', 'email'],
    useWhen: {
      operator: 'AND',
      rules: [{ field: 'company.industry', operator: '=', value: '3pl' }],
    },
    dontUseWhen: {
      operator: 'OR',
      rules: [{ field: 'company.isCustomer', operator: '=', value: true }],
    },
    priority: 5,
  },
]

export async function seedBizdevPlaybooks(em: EntityManager, scope: PlaybookScope): Promise<void> {
  const existing = await findOneWithDecryption(
    em,
    BizdevStrategy,
    { name: DEMO_STRATEGY_NAME, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
    {},
    scope,
  )
  if (existing) return
  const now = new Date()
  await em.transactional(async (tem) => {
    const strategy = tem.create(BizdevStrategy, {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      name: DEMO_STRATEGY_NAME,
      description: 'Demo strategy: logistics companies in DACH and Poland with a recent leadership or fleet trigger.',
      managerUserId: null,
      status: 'active',
      currentVersionId: null,
    })
    tem.persist(strategy)
    await tem.flush()
    const content = DEMO_STRATEGY_CONTENT
    const version = tem.create(BizdevStrategyVersion, {
      tenantId: scope.tenantId,
      organizationId: scope.organizationId,
      strategyId: strategy.id,
      versionNumber: 1,
      status: 'published',
      segment: content.segment,
      industries: [...content.industries],
      sizeMin: content.sizeMin,
      sizeMax: content.sizeMax,
      geographies: [...content.geographies],
      targetSeats: content.targetSeats.map((seat) => ({ ...seat })),
      triggers: content.triggers.map((trigger) => ({ ...trigger })),
      weights: { ...content.weights },
      bandThresholds: { ...content.bandThresholds },
      confidenceThreshold: toThresholdColumn(content.confidenceThreshold),
      contentHash: computeContentHash(content),
      changelog: 'Initial demo strategy.',
      publishedAt: now,
      publishedByUserId: null,
    })
    tem.persist(version)
    await tem.flush()
    strategy.currentVersionId = version.id
    for (const hook of DEMO_HOOKS) {
      tem.persist(
        tem.create(BizdevHook, {
          tenantId: scope.tenantId,
          organizationId: scope.organizationId,
          strategyId: hook.strategyScoped ? strategy.id : null,
          title: hook.title,
          caseSummary: hook.caseSummary,
          publishedCaseUrl: hook.publishedCaseUrl,
          publishedFigures: hook.publishedFigures.map((figure) => ({ ...figure })),
          messageTemplate: hook.messageTemplate,
          channels: [...hook.channels],
          useWhen: hook.useWhen,
          dontUseWhen: hook.dontUseWhen,
          priority: hook.priority,
          status: hook.status,
          wentLiveAt: hook.status === 'live' ? now : null,
          wentLiveByUserId: null,
        }),
      )
    }
    await tem.flush()
  })
}
