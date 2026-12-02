/** @jest-environment node */
const findOneWithDecryption = jest.fn()
jest.mock('@open-mercato/shared/lib/encryption/find', () => ({
  findOneWithDecryption: (...args: unknown[]) => findOneWithDecryption(...args),
  findWithDecryption: jest.fn(),
}))
jest.mock('@open-mercato/shared/lib/i18n/server', () => ({
  resolveTranslations: async () => ({ translate: (_key: string, fallback: string) => fallback }),
}))
jest.mock('@open-mercato/core/modules/workflows/data/entities', () => ({ WorkflowInstance: class WorkflowInstance {} }))
jest.mock('@open-mercato/documents/modules/documents/data/entities', () => ({ Document: class Document {} }))
jest.mock('../lib/reviewRunner', () => ({ startNdaReviewRunInProcess: jest.fn() }))
jest.mock('../lib/crm', () => ({
  loadClientCompany: jest.fn(async (_em: unknown, _scope: unknown, id: string) =>
    id === '7e8f9a0b-1c2d-4e3f-8a4b-5c6d7e8f9a0b' ? { id, displayName: 'Harbor Lane Analytics' } : null,
  ),
  loadMeeting: jest.fn(async () => null),
}))
jest.mock('../data/entities', () => ({
  LegalCase: class LegalCase {},
  LegalMatter: class LegalMatter {},
}))

import {
  attachDocumentToCaseCommand,
  createLegalCaseCommand,
  setReviewRunStarterForTests,
  startLegalMatterReviewCommand,
} from '../commands/cases'
import type { CommandRuntimeContext } from '@open-mercato/shared/lib/commands'

const SCOPE = { tenantId: '0b4c1d2e-3f40-4a51-8b62-7c8d9e0f1a2b', organizationId: '5a6b7c8d-9e0f-4a1b-8c2d-3e4f5a6b7c8d' }
const COMPANY_ID = '7e8f9a0b-1c2d-4e3f-8a4b-5c6d7e8f9a0b'
const CASE_ID = '2a3b4c5d-6e7f-4a8b-9c0d-1e2f3a4b5c6d'
const DOCUMENT_ID = '3f0b8f4e-7c55-4f4e-9d61-2f8a0c1b5d10'
const MATTER_ID = '9b1d2c3e-4f50-4a61-8b72-0c1d2e3f4a5b'
const USER_ID = '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f'

type Row = Record<string, unknown> & { id: string }

function buildHarness(counts: { matters?: number; duplicates?: number; activeRuns?: number } = {}) {
  const created: Array<{ entity: string; row: Row }> = []
  const marks: Array<Record<string, unknown>> = []
  let countCalls = 0
  const em = {
    create: jest.fn((entity: { name: string }, data: Record<string, unknown>) => {
      const row = { id: `${entity.name}-${created.length + 1}`, updatedAt: new Date('2026-12-01T10:00:00Z'), ...data } as Row
      created.push({ entity: entity.name, row })
      return row
    }),
    persist: jest.fn(),
    flush: jest.fn().mockResolvedValue(undefined),
    count: jest.fn(async (entity: { name: string }) => {
      countCalls += 1
      if (entity.name === 'WorkflowInstance') return counts.activeRuns ?? 0
      if (countCalls === 1) return counts.duplicates ?? 0
      return counts.matters ?? 0
    }),
  }
  em.create.mockName('create')
  const dataEngine = { markOrmEntityChange: jest.fn((entry: Record<string, unknown>) => marks.push(entry)) }
  const container = {
    resolve: (name: string) => {
      if (name === 'em') return { fork: () => em }
      if (name === 'dataEngine') return dataEngine
      throw new Error(`[internal] unexpected ${name}`)
    },
  }
  const ctx = {
    container,
    auth: { sub: USER_ID, tenantId: SCOPE.tenantId, orgId: SCOPE.organizationId },
    organizationScope: null,
    selectedOrganizationId: SCOPE.organizationId,
    organizationIds: [SCOPE.organizationId],
  } as unknown as CommandRuntimeContext
  return { em, ctx, created, marks }
}

describe('legal case commands', () => {
  beforeEach(() => {
    findOneWithDecryption.mockReset()
    setReviewRunStarterForTests(null)
  })

  it('creates a case with the client name snapshot and emits legal_review.case.created', async () => {
    const { ctx, created, marks } = buildHarness()
    const result = await createLegalCaseCommand.execute(
      { ...SCOPE, reference: 'LC-2026-014', title: 'NDA', clientCompanyId: COMPANY_ID, practiceArea: 'commercial', status: 'intake' },
      ctx,
    )
    expect(created[0]).toMatchObject({ entity: 'LegalCase', row: { clientName: 'Harbor Lane Analytics', clientCompanyId: COMPANY_ID } })
    expect(result.id).toBe(created[0].row.id)
    expect(marks[0]).toMatchObject({ action: 'created', events: { module: 'legal_review', entity: 'case' } })
  })

  it('rejects a case for an unknown client company', async () => {
    const { ctx } = buildHarness()
    await expect(
      createLegalCaseCommand.execute(
        { ...SCOPE, reference: 'LC-1', title: 'NDA', clientCompanyId: CASE_ID, practiceArea: 'commercial', status: 'intake' },
        ctx,
      ),
    ).rejects.toMatchObject({ status: 400 })
  })

  it('attaches a document as a requested matter numbered within the case', async () => {
    findOneWithDecryption.mockImplementation(async (_em: unknown, entity: { name: string }) => {
      if (entity.name === 'LegalCase') {
        return { id: CASE_ID, ...SCOPE, reference: 'LC-2026-014', title: 'NDA work', clientName: 'Harbor Lane Analytics', responsibleUserId: null }
      }
      if (entity.name === 'Document') return { id: DOCUMENT_ID }
      return null
    })
    const { ctx, created, marks } = buildHarness({ duplicates: 0, matters: 1 })
    const result = await attachDocumentToCaseCommand.execute(
      { ...SCOPE, caseId: CASE_ID, documentId: DOCUMENT_ID, agreementType: 'mutual_nda', paper: 'counterparty' },
      ctx,
    )
    const matter = created.find((entry) => entry.entity === 'LegalMatter')?.row
    expect(matter).toMatchObject({
      caseId: CASE_ID,
      documentId: DOCUMENT_ID,
      reference: 'LC-2026-014-D2',
      counterparty: 'Harbor Lane Analytics',
      stage: 'requested',
      requestedByUserId: USER_ID,
      assigneeUserId: USER_ID,
    })
    expect(result).toMatchObject({ caseId: CASE_ID, documentId: DOCUMENT_ID })
    expect(marks[0]).toMatchObject({ action: 'created', events: { entity: 'matter' } })
  })

  it('refuses to attach the same document twice', async () => {
    findOneWithDecryption.mockImplementation(async (_em: unknown, entity: { name: string }) =>
      entity.name === 'LegalCase' ? { id: CASE_ID, ...SCOPE, reference: 'LC-1', clientName: 'X' } : { id: DOCUMENT_ID },
    )
    const { ctx } = buildHarness({ duplicates: 1 })
    await expect(
      attachDocumentToCaseCommand.execute(
        { ...SCOPE, caseId: CASE_ID, documentId: DOCUMENT_ID, agreementType: 'mutual_nda', paper: 'counterparty' },
        ctx,
      ),
    ).rejects.toMatchObject({ status: 409 })
  })

  it('starts the review for a case matter and moves the case to in_review', async () => {
    const matter = { id: MATTER_ID, documentId: DOCUMENT_ID, caseId: CASE_ID, requestedByUserId: null, stage: 'requested' }
    const legalCase = { id: CASE_ID, ...SCOPE, status: 'in_progress', updatedAt: new Date() }
    findOneWithDecryption.mockImplementation(async (_em: unknown, entity: { name: string }) =>
      entity.name === 'LegalMatter' ? matter : legalCase,
    )
    const starter = jest.fn().mockResolvedValue({ id: 'run-1' })
    setReviewRunStarterForTests(starter)
    const { ctx, marks } = buildHarness({ activeRuns: 0 })
    const result = await startLegalMatterReviewCommand.execute({ ...SCOPE, matterId: MATTER_ID }, ctx)
    expect(result).toEqual({ started: true, instanceId: 'run-1', correlationKey: `legal_review:${DOCUMENT_ID}` })
    expect(starter).toHaveBeenCalledWith(expect.objectContaining({ initiatedBy: USER_ID }))
    expect(matter.stage).toBe('review')
    expect(legalCase.status).toBe('in_review')
    expect(marks[0]).toMatchObject({ action: 'updated', events: { entity: 'case' } })
  })

  it('returns 404 when the matter does not exist', async () => {
    findOneWithDecryption.mockResolvedValue(null)
    const { ctx } = buildHarness()
    await expect(startLegalMatterReviewCommand.execute({ ...SCOPE, matterId: MATTER_ID }, ctx)).rejects.toMatchObject({ status: 404 })
  })
})
