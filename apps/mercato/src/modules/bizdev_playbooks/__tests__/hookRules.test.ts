import { hookCreateSchema, hookUpdateSchema, type PublishedFigure } from '../data/validators'
import { validateHookCondition } from '../lib/conditionValidation'
import {
  changedFrozenFields,
  collectGoLiveIssues,
  extractTemplatePlaceholders,
  formatFigure,
  isEmptyCondition,
  renderTemplatePreview,
  type HookLiveCandidate,
} from '../lib/hookRules'
import { DEMO_HOOKS } from '../lib/seeds'

const figure: PublishedFigure = { key: 'dispatch_time', label: 'Dispatch planning time', value: '-32', unit: '%' }

function liveReady(overrides: Partial<HookLiveCandidate> = {}): HookLiveCandidate {
  return {
    publishedCaseUrl: 'https://example.com/cases/dispatch',
    publishedFigures: [figure],
    messageTemplate: 'Hi {{person.firstName}}, {{company.name}} could cut planning time by {{figure.dispatch_time}}.',
    channels: ['linkedin_dm'],
    useWhen: { operator: 'AND', rules: [{ field: 'company.headcount', operator: '>=', value: 200 }] },
    ...overrides,
  }
}

describe('hook go-live validation', () => {
  it('passes for a complete hook', () => {
    expect(collectGoLiveIssues(liveReady())).toEqual([])
  })

  it('requires a case URL, at least one figure, a non-empty use_when and a channel', () => {
    expect(collectGoLiveIssues(liveReady({ publishedCaseUrl: null }))).toContain('published_case_url')
    expect(collectGoLiveIssues(liveReady({ publishedCaseUrl: '  ' }))).toContain('published_case_url')
    expect(collectGoLiveIssues(liveReady({ publishedFigures: [], messageTemplate: 'Hi {{person.firstName}}' }))).toEqual([
      'published_figures',
    ])
    expect(collectGoLiveIssues(liveReady({ useWhen: null }))).toContain('use_when')
    expect(collectGoLiveIssues(liveReady({ useWhen: { operator: 'AND', rules: [] } }))).toContain('use_when')
    expect(collectGoLiveIssues(liveReady({ channels: [] }))).toContain('channels')
  })

  it('requires a template whose figure placeholders all exist', () => {
    expect(collectGoLiveIssues(liveReady({ messageTemplate: '' }))).toContain('message_template')
    expect(collectGoLiveIssues(liveReady({ messageTemplate: 'Saved {{figure.unknown_key}} hours' }))).toEqual([
      'template_figure:unknown_key',
    ])
    expect(collectGoLiveIssues(liveReady({ messageTemplate: 'Hello {{person.lastName}}' }))).toEqual([
      'template_placeholder:person.lastName',
    ])
  })

  it('reports every missing item at once', () => {
    expect(collectGoLiveIssues({ publishedFigures: [], channels: [], messageTemplate: null, useWhen: null })).toEqual([
      'published_case_url',
      'published_figures',
      'use_when',
      'channels',
      'message_template',
    ])
  })

  it('accepts the seeded live hooks and rejects the seeded draft', () => {
    for (const seed of DEMO_HOOKS) {
      const issues = collectGoLiveIssues(seed)
      if (seed.status === 'live') expect(issues).toEqual([])
      else expect(issues).toContain('published_case_url')
    }
  })

  it('keeps every seeded condition valid for the business_rules engine', () => {
    for (const seed of DEMO_HOOKS) {
      expect(validateHookCondition('useWhen', seed.useWhen)).toBeNull()
      expect(validateHookCondition('dontUseWhen', seed.dontUseWhen)).toBeNull()
    }
  })
})

describe('template helpers', () => {
  it('extracts figure and fact placeholders', () => {
    expect(
      extractTemplatePlaceholders('{{ figure.a }} {{fact.trigger:new_coo}} {{company.name}} {{figure.a}} {{oops}}'),
    ).toEqual({ figureKeys: ['a'], factKeys: ['trigger:new_coo'], unknown: ['oops'] })
  })

  it('renders a preview with labelled figure values', () => {
    expect(formatFigure({ value: '9', unit: 'days' })).toBe('9 days')
    expect(formatFigure({ value: '-32', unit: '%' })).toBe('-32%')
    expect(
      renderTemplatePreview('Hi {{person.firstName}} at {{company.name}}: {{figure.dispatch_time}} {{fact.x}}', {
        firstName: 'Jana',
        companyName: 'Example Freight',
        figures: [figure],
      }),
    ).toBe('Hi Jana at Example Freight: -32% {{fact.x}}')
  })
})

describe('live hook freeze', () => {
  const existing = {
    useWhen: { field: 'company.headcount', operator: '>=', value: 200 },
    dontUseWhen: null,
    publishedFigures: [figure],
  }

  it('detects changes to rules and figures only', () => {
    expect(changedFrozenFields(existing, {})).toEqual([])
    expect(changedFrozenFields(existing, { useWhen: { field: 'company.headcount', operator: '>=', value: 200 } })).toEqual([])
    expect(changedFrozenFields(existing, { useWhen: { field: 'company.headcount', operator: '>=', value: 300 } })).toEqual([
      'useWhen',
    ])
    expect(changedFrozenFields(existing, { dontUseWhen: { field: 'company.isCustomer', operator: '=', value: true } })).toEqual([
      'dontUseWhen',
    ])
    expect(changedFrozenFields(existing, { publishedFigures: [{ ...figure, value: ' -32 ' }] })).toEqual([])
    expect(changedFrozenFields(existing, { publishedFigures: [{ ...figure, value: '-30' }] })).toEqual(['publishedFigures'])
  })

  it('treats nested empty groups as empty conditions', () => {
    expect(isEmptyCondition({ operator: 'AND', rules: [{ operator: 'OR', rules: [] }] })).toBe(true)
    expect(isEmptyCondition({ field: 'a', operator: '=', value: 1 })).toBe(false)
  })
})

describe('hook validators', () => {
  it('refuses over-long text and invalid figures instead of truncating', () => {
    expect(hookCreateSchema.safeParse({ title: 'x'.repeat(201) }).success).toBe(false)
    expect(hookCreateSchema.safeParse({ title: 'Ok', caseSummary: 'x'.repeat(2001) }).success).toBe(false)
    expect(hookCreateSchema.safeParse({ title: 'Ok', messageTemplate: 'x'.repeat(1201) }).success).toBe(false)
    const figures = Array.from({ length: 11 }, (_, index) => ({ key: `k${index}`, label: 'L', value: '1' }))
    expect(hookCreateSchema.safeParse({ title: 'Ok', publishedFigures: figures }).success).toBe(false)
    expect(hookCreateSchema.safeParse({ title: 'Ok', publishedFigures: [figure, figure] }).success).toBe(false)
    expect(hookCreateSchema.safeParse({ title: 'Ok', publishedCaseUrl: 'javascript:alert(1)' }).success).toBe(false)
    expect(hookCreateSchema.safeParse({ title: 'Ok', channels: ['fax'] }).success).toBe(false)
  })

  it('accepts a complete hook and a partial update', () => {
    expect(hookCreateSchema.safeParse({ ...DEMO_HOOKS[0], strategyId: null }).success).toBe(true)
    expect(hookUpdateSchema.safeParse({ id: '11111111-1111-4111-8111-111111111111', priority: 3 }).success).toBe(true)
  })

  it('rejects invalid condition field paths through the business_rules validator', () => {
    const issue = validateHookCondition('useWhen', { field: 'facts.trigger:new_coo.ageDays', operator: '<=', value: 10 })
    expect(issue?.field).toBe('useWhen')
  })
})
