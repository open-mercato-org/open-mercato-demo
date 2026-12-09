/**
 * Review-playbook tools: list playbooks and their rules, add a rule, change a
 * rule. Every call goes through this module's own CRUD routes in-process, so
 * ACL (`documents.review_playbooks.manage` for writes), optimistic locking, the
 * `documents.review_rule.*` commands, their undo and the playbook version bump
 * stay the single implementation. Writes are `isMutation: true`: chat turns
 * them into an approval card, MCP follows its configured mutation mode.
 */
import { z } from 'zod'
import { resolveTranslations } from '@open-mercato/shared/lib/i18n/server'
import { DOCUMENTS_ENTITY_IDS } from './constants'
import {
  callDocumentsRoute,
  type DocumentsAiToolDefinition,
  type DocumentsRouteHandler,
  type DocumentsToolContext,
  type DocumentsToolPreview,
} from './reviewToolSupport'

export const REVIEW_PLAYBOOK_TOOL_NAMES = {
  listPlaybooks: 'documents.list_review_playbooks',
  listRules: 'documents.list_review_rules',
  createRule: 'documents.create_review_rule',
  updateRule: 'documents.update_review_rule',
} as const

const PLAYBOOKS_PATH = '/api/documents/review-playbooks'
const RULES_PATH = '/api/documents/review-rules'
const LIST_PAGE_SIZE = 100
const SORT_ORDER_STEP = 10
const SEVERITIES = ['blocking', 'warning', 'info'] as const
const RULE_CODE_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

type Translate = (key: string, fallback: string, params?: Record<string, string | number>) => string

async function loadTranslate(): Promise<Translate> {
  const { translate } = await resolveTranslations()
  return (key, fallback, params) => translate(key, fallback, params)
}

const playbookItemSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  version: z.number().optional(),
  isActive: z.boolean().optional(),
  updatedAt: z.string().nullable().optional(),
})
type PlaybookItem = z.infer<typeof playbookItemSchema>

const ruleItemSchema = z.object({
  id: z.string(),
  playbookId: z.string(),
  code: z.string(),
  title: z.string(),
  topic: z.string().nullable(),
  position: z.string(),
  preferredWording: z.string().nullable(),
  severity: z.enum(SEVERITIES),
  sortOrder: z.number(),
  isActive: z.boolean(),
  updatedAt: z.string().nullable().optional(),
})
type RuleItem = z.infer<typeof ruleItemSchema>

const listBodySchema = <T extends z.ZodTypeAny>(item: T) => z.object({ items: z.array(item) })

async function loadRoute(kind: 'playbooks' | 'rules'): Promise<Record<'GET' | 'POST' | 'PUT', DocumentsRouteHandler>> {
  const route = kind === 'playbooks'
    ? await import('../api/review-playbooks/route')
    : await import('../api/review-rules/route')
  return {
    GET: route.GET as DocumentsRouteHandler,
    POST: route.POST as DocumentsRouteHandler,
    PUT: route.PUT as DocumentsRouteHandler,
  }
}

async function fetchPlaybooks(ctx: DocumentsToolContext, query: Record<string, string | number | undefined>): Promise<PlaybookItem[]> {
  const route = await loadRoute('playbooks')
  const call = await callDocumentsRoute<unknown>(ctx, route.GET, {
    method: 'GET',
    path: PLAYBOOKS_PATH,
    params: {},
    query: { page: 1, pageSize: LIST_PAGE_SIZE, ...query },
  })
  if (!call.ok) throw new Error(call.error)
  return listBodySchema(playbookItemSchema).parse(call.body).items
}

async function fetchRules(ctx: DocumentsToolContext, query: Record<string, string | number | undefined>): Promise<RuleItem[]> {
  const route = await loadRoute('rules')
  const call = await callDocumentsRoute<unknown>(ctx, route.GET, {
    method: 'GET',
    path: RULES_PATH,
    params: {},
    query: { page: 1, pageSize: LIST_PAGE_SIZE, sortField: 'sortOrder', sortDir: 'asc', ...query },
  })
  if (!call.ok) throw new Error(call.error)
  return listBodySchema(ruleItemSchema).parse(call.body).items
}

const playbookRefSchema = z.object({
  playbookId: z.string().uuid().optional().describe('Playbook id. Give this or playbookCode.'),
  playbookCode: z.string().trim().min(1).max(64).optional().describe('Playbook code, for example "nda-standard".'),
})

async function resolvePlaybook(ctx: DocumentsToolContext, ref: z.infer<typeof playbookRefSchema>): Promise<PlaybookItem> {
  const translate = await loadTranslate()
  if (!ref.playbookId && !ref.playbookCode) {
    throw new Error(translate('documents.reviewPlaybooks.tools.errors.playbookRequired', 'Name the playbook by id or code.'))
  }
  const candidates = ref.playbookId
    ? await fetchPlaybooks(ctx, { id: ref.playbookId })
    : await fetchPlaybooks(ctx, { code: ref.playbookCode })
  const match = ref.playbookId
    ? candidates.find((item) => item.id === ref.playbookId)
    : candidates.find((item) => item.code.toLowerCase() === ref.playbookCode?.toLowerCase())
  if (!match) {
    throw new Error(translate('documents.reviewPlaybooks.tools.errors.playbookNotFound', 'Review playbook not found.'))
  }
  return match
}

async function resolveRule(ctx: DocumentsToolContext, playbookId: string, ruleId: string): Promise<RuleItem> {
  const rules = await fetchRules(ctx, { playbookId, id: ruleId })
  const rule = rules.find((item) => item.id === ruleId)
  if (!rule) {
    const translate = await loadTranslate()
    throw new Error(translate('documents.reviewPlaybooks.tools.errors.ruleNotFound', 'Review rule not found in this playbook.'))
  }
  return rule
}

function ruleForAgent(rule: RuleItem) {
  return {
    id: rule.id,
    code: rule.code,
    title: rule.title,
    topic: rule.topic,
    severity: rule.severity,
    position: rule.position,
    preferredWording: rule.preferredWording,
    sortOrder: rule.sortOrder,
    isActive: rule.isActive,
  }
}

export const listReviewPlaybooksInputSchema = z.object({
  search: z.string().trim().max(200).optional().describe('Filter by name or code.'),
})
type ListReviewPlaybooksInput = z.infer<typeof listReviewPlaybooksInputSchema>

export async function listReviewPlaybooks(input: ListReviewPlaybooksInput, ctx: DocumentsToolContext) {
  const parsed = listReviewPlaybooksInputSchema.parse(input)
  const playbooks = await fetchPlaybooks(ctx, { search: parsed.search || undefined })
  return {
    playbooks: playbooks.map((item) => ({
      id: item.id,
      code: item.code,
      name: item.name,
      description: item.description ?? null,
      version: item.version ?? null,
      isActive: item.isActive ?? true,
    })),
  }
}

export const listReviewRulesInputSchema = playbookRefSchema.extend({
  includeInactive: z.boolean().optional().describe('Also list deactivated rules. Defaults to false.'),
})
type ListReviewRulesInput = z.infer<typeof listReviewRulesInputSchema>

export async function listReviewRules(input: ListReviewRulesInput, ctx: DocumentsToolContext) {
  const parsed = listReviewRulesInputSchema.parse(input)
  const playbook = await resolvePlaybook(ctx, parsed)
  const rules = await fetchRules(ctx, { playbookId: playbook.id, isActive: parsed.includeInactive ? undefined : 'true' })
  return {
    playbook: { id: playbook.id, code: playbook.code, name: playbook.name, version: playbook.version ?? null },
    rules: rules.map(ruleForAgent),
  }
}

const ruleFieldsSchema = z.object({
  title: z.string().trim().min(1).max(200).describe('Short rule title, for example "Non-compete".'),
  topic: z.string().trim().max(120).optional().describe('Clause topic the rule covers, for example "Restrictive covenants".'),
  position: z.string().trim().min(1).max(4000).describe('The firm position a compliant clause must meet.'),
  preferredWording: z.string().trim().max(4000).optional().describe('Model clause the reviewer may suggest as a replacement.'),
  severity: z.enum(SEVERITIES).describe('blocking, warning or info.'),
  sortOrder: z.number().int().min(0).max(100000).optional().describe('Position in the rule list. Defaults to after the last rule.'),
})

export const createReviewRuleInputSchema = playbookRefSchema.merge(ruleFieldsSchema).extend({
  code: z.string().trim().min(1).max(64).regex(RULE_CODE_PATTERN).describe('Unique rule code in the playbook, for example "NDA-7.1".'),
})
type CreateReviewRuleInput = z.infer<typeof createReviewRuleInputSchema>

export const updateReviewRuleInputSchema = playbookRefSchema.merge(ruleFieldsSchema.partial()).extend({
  ruleId: z.string().uuid().describe('Id of the rule to change (from documents.list_review_rules).'),
  code: z.string().trim().min(1).max(64).regex(RULE_CODE_PATTERN).optional(),
  isActive: z.boolean().optional().describe('Set false to deactivate the rule, true to restore it.'),
})
type UpdateReviewRuleInput = z.infer<typeof updateReviewRuleInputSchema>

const RULE_FIELD_KEYS = ['code', 'title', 'topic', 'position', 'preferredWording', 'severity', 'sortOrder', 'isActive'] as const
type RuleFieldKey = typeof RULE_FIELD_KEYS[number]

const RULE_FIELD_LABELS: Record<RuleFieldKey, { key: string; fallback: string }> = {
  code: { key: 'documents.reviewPlaybooks.rules.fields.code', fallback: 'Code' },
  title: { key: 'documents.reviewPlaybooks.rules.fields.title', fallback: 'Title' },
  topic: { key: 'documents.reviewPlaybooks.rules.fields.topic', fallback: 'Topic' },
  position: { key: 'documents.reviewPlaybooks.rules.fields.position', fallback: 'Firm position' },
  preferredWording: { key: 'documents.reviewPlaybooks.rules.fields.preferredWording', fallback: 'Preferred wording' },
  severity: { key: 'documents.reviewPlaybooks.rules.fields.severity', fallback: 'Severity' },
  sortOrder: { key: 'documents.reviewPlaybooks.rules.fields.sortOrder', fallback: 'Order' },
  isActive: { key: 'documents.reviewPlaybooks.rules.fields.isActive', fallback: 'Active' },
}

function fieldLabels(translate: Translate, keys: readonly RuleFieldKey[]): Record<string, string> {
  return Object.fromEntries(keys.map((key) => [key, translate(RULE_FIELD_LABELS[key].key, RULE_FIELD_LABELS[key].fallback)]))
}

function pickRuleFields(source: Partial<Record<RuleFieldKey, unknown>>): Partial<Record<RuleFieldKey, unknown>> {
  const picked: Partial<Record<RuleFieldKey, unknown>> = {}
  for (const key of RULE_FIELD_KEYS) {
    if (source[key] !== undefined) picked[key] = source[key]
  }
  return picked
}

function nextSortOrder(rules: RuleItem[]): number {
  const highest = rules.reduce((max, rule) => Math.max(max, rule.sortOrder), 0)
  return highest + SORT_ORDER_STEP
}

async function buildCreateBody(input: CreateReviewRuleInput, ctx: DocumentsToolContext) {
  const parsed = createReviewRuleInputSchema.parse(input)
  const playbook = await resolvePlaybook(ctx, parsed)
  const existing = await fetchRules(ctx, { playbookId: playbook.id })
  if (existing.some((rule) => rule.code.toLowerCase() === parsed.code.toLowerCase())) {
    const translate = await loadTranslate()
    throw new Error(translate(
      'documents.reviewPlaybooks.tools.errors.duplicateCode',
      'A rule with code {code} already exists in this playbook.',
      { code: parsed.code },
    ))
  }
  const body = {
    playbookId: playbook.id,
    code: parsed.code,
    title: parsed.title,
    topic: parsed.topic ?? null,
    position: parsed.position,
    preferredWording: parsed.preferredWording ?? null,
    severity: parsed.severity,
    sortOrder: parsed.sortOrder ?? nextSortOrder(existing),
    isActive: true,
  }
  return { playbook, body }
}

export async function previewCreateReviewRule(input: CreateReviewRuleInput, ctx: DocumentsToolContext): Promise<DocumentsToolPreview> {
  const { playbook, body } = await buildCreateBody(input, ctx)
  const translate = await loadTranslate()
  const after = pickRuleFields(body)
  return {
    recordId: playbook.id,
    entityType: DOCUMENTS_ENTITY_IDS.documentReviewRule,
    recordVersion: null,
    before: {},
    after,
    display: { fieldLabels: fieldLabels(translate, RULE_FIELD_KEYS), after },
  }
}

export async function createReviewRule(input: CreateReviewRuleInput, ctx: DocumentsToolContext) {
  const { playbook, body } = await buildCreateBody(input, ctx)
  const route = await loadRoute('rules')
  const call = await callDocumentsRoute<{ id: string; playbookVersion?: number }>(ctx, route.POST, {
    method: 'POST',
    path: RULES_PATH,
    params: {},
    body,
  })
  if (!call.ok) throw new Error(call.error)
  const rule = await resolveRule(ctx, playbook.id, call.body.id)
  return {
    recordId: rule.id,
    commandName: 'documents.review_rule.create',
    playbook: { id: playbook.id, code: playbook.code, version: call.body.playbookVersion ?? null },
    rule: ruleForAgent(rule),
  }
}

async function buildUpdate(input: UpdateReviewRuleInput, ctx: DocumentsToolContext) {
  const parsed = updateReviewRuleInputSchema.parse(input)
  const playbook = await resolvePlaybook(ctx, parsed)
  const current = await resolveRule(ctx, playbook.id, parsed.ruleId)
  const changes = pickRuleFields(parsed)
  if (Object.keys(changes).length === 0) {
    const translate = await loadTranslate()
    throw new Error(translate('documents.reviewPlaybooks.tools.errors.noChanges', 'Name at least one field to change.'))
  }
  return { playbook, current, changes }
}

export async function previewUpdateReviewRule(input: UpdateReviewRuleInput, ctx: DocumentsToolContext): Promise<DocumentsToolPreview> {
  const { current, changes } = await buildUpdate(input, ctx)
  const translate = await loadTranslate()
  const keys = RULE_FIELD_KEYS.filter((key) => key in changes)
  const before = Object.fromEntries(keys.map((key) => [key, current[key]]))
  return {
    recordId: current.id,
    entityType: DOCUMENTS_ENTITY_IDS.documentReviewRule,
    recordVersion: current.updatedAt ?? null,
    before,
    after: changes,
    display: { fieldLabels: fieldLabels(translate, keys), before, after: changes },
  }
}

export async function updateReviewRule(input: UpdateReviewRuleInput, ctx: DocumentsToolContext) {
  const { playbook, current, changes } = await buildUpdate(input, ctx)
  const route = await loadRoute('rules')
  const call = await callDocumentsRoute<{ id: string; playbookVersion?: number }>(ctx, route.PUT, {
    method: 'PUT',
    path: RULES_PATH,
    params: {},
    body: { id: current.id, ...changes, expectedUpdatedAt: current.updatedAt ?? null },
  })
  if (!call.ok) throw new Error(call.error)
  const rule = await resolveRule(ctx, playbook.id, current.id)
  return {
    recordId: rule.id,
    commandName: 'documents.review_rule.update',
    playbook: { id: playbook.id, code: playbook.code, version: call.body.playbookVersion ?? null },
    rule: ruleForAgent(rule),
  }
}

const READ_TAGS = ['documents', 'review', 'playbook', 'read']
const WRITE_TAGS = ['documents', 'review', 'playbook', 'write']
const MANAGE_FEATURES = ['documents.view', 'documents.review_playbooks.manage']

export const reviewPlaybookTools: DocumentsAiToolDefinition[] = [
  {
    name: REVIEW_PLAYBOOK_TOOL_NAMES.listPlaybooks,
    displayName: 'List review playbooks',
    description: 'List the review playbooks the firm reviews documents against: id, code, name, description, version, active flag.',
    inputSchema: listReviewPlaybooksInputSchema,
    requiredFeatures: ['documents.view'],
    tags: READ_TAGS,
    isMutation: false,
    handler: listReviewPlaybooks,
  } as DocumentsAiToolDefinition,
  {
    name: REVIEW_PLAYBOOK_TOOL_NAMES.listRules,
    displayName: 'List review playbook rules',
    description:
      'List the rules of one review playbook (by id or code) in review order: id, code, title, topic, severity, firm position, '
      + 'preferred wording, order and active flag. Use it before adding or changing a rule.',
    inputSchema: listReviewRulesInputSchema,
    requiredFeatures: ['documents.view'],
    tags: READ_TAGS,
    isMutation: false,
    handler: listReviewRules,
  } as DocumentsAiToolDefinition,
  {
    name: REVIEW_PLAYBOOK_TOOL_NAMES.createRule,
    displayName: 'Add review playbook rule',
    description:
      'Add a rule to a review playbook (by id or code): unique code, title, topic, firm position, optional preferred wording and '
      + 'severity (blocking, warning, info). Goes to the end of the list unless sortOrder is given. Bumps the playbook version; '
      + 'the next AI review uses it. Needs the user\'s approval.',
    inputSchema: createReviewRuleInputSchema,
    requiredFeatures: MANAGE_FEATURES,
    tags: WRITE_TAGS,
    isMutation: true,
    loadBeforeRecord: previewCreateReviewRule,
    handler: createReviewRule,
  } as DocumentsAiToolDefinition,
  {
    name: REVIEW_PLAYBOOK_TOOL_NAMES.updateRule,
    displayName: 'Change review playbook rule',
    description:
      'Change fields of one review playbook rule (by ruleId), or deactivate it with isActive false. Only the fields you pass '
      + 'change. Bumps the playbook version. Needs the user\'s approval.',
    inputSchema: updateReviewRuleInputSchema,
    requiredFeatures: MANAGE_FEATURES,
    tags: WRITE_TAGS,
    isMutation: true,
    loadBeforeRecord: previewUpdateReviewRule,
    handler: updateReviewRule,
  } as DocumentsAiToolDefinition,
]
