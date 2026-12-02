import type { EntityManager } from '@mikro-orm/postgresql'
import { LegalMatter, type LegalCase } from '../data/entities'
import type { LegalCaseAttachDocumentInput } from '../data/validators'
import { buildCaseMatterReference } from './caseItems'

/**
 * Creates the legal matter that links a document to a case. Shared by the
 * attach command and the demo seed. The matter starts in `requested`; the
 * review runs only when someone chooses "Run AI review".
 */
export async function createCaseMatter(
  em: EntityManager,
  legalCase: LegalCase,
  input: Omit<LegalCaseAttachDocumentInput, 'tenantId' | 'organizationId' | 'caseId'>,
  fallbackUserId: string | null,
): Promise<LegalMatter> {
  const position = (await em.count(LegalMatter, {
    tenantId: legalCase.tenantId,
    organizationId: legalCase.organizationId,
    caseId: legalCase.id,
  })) + 1
  const requestedByUserId = input.requestedByUserId ?? fallbackUserId
  const matter = em.create(LegalMatter, {
    tenantId: legalCase.tenantId,
    organizationId: legalCase.organizationId,
    documentId: input.documentId,
    caseId: legalCase.id,
    reference: input.reference ?? buildCaseMatterReference(legalCase.reference, position),
    counterparty: legalCase.clientName,
    purpose: input.purpose ?? legalCase.title,
    jurisdiction: input.jurisdiction ?? null,
    agreementType: input.agreementType ?? 'mutual_nda',
    paper: input.paper ?? 'counterparty',
    requestedByUserId: requestedByUserId ?? null,
    assigneeUserId: input.assigneeUserId ?? legalCase.responsibleUserId ?? requestedByUserId ?? null,
    stage: 'requested',
    dueAt: input.dueAt ?? null,
    createdAt: new Date(),
    updatedAt: new Date(),
  })
  em.persist(matter)
  await em.flush()
  return matter
}

