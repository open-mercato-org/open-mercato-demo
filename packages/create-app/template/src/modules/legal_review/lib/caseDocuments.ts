import type { EntityManager } from '@mikro-orm/postgresql'
import { findWithDecryption } from '@open-mercato/shared/lib/encryption/find'
import { LegalMatter } from '../data/entities'
import type { LegalCaseDocumentItem } from '../data/validators'
import type { LegalReviewScope } from './release'
import { normalizeLegalMatterStage } from './stages'

export const CASE_DOCUMENTS_LIMIT = 100

type FindingSummary = {
  reviewedAt: string | null
  open: { blocking: number; warning: number; info: number }
  decided: { applied: number; kept: number }
}

export type CaseDocumentLoaders = {
  loadTitles: (documentIds: string[]) => Promise<Map<string, string>>
  loadSummary: (documentId: string) => Promise<FindingSummary>
}

/**
 * The documents attached to a case (its matters), each with the stage of its
 * matter and the counts of the latest Documents review.
 */
export async function listCaseDocuments(
  em: EntityManager,
  scope: LegalReviewScope,
  caseId: string,
  loaders: CaseDocumentLoaders,
): Promise<LegalCaseDocumentItem[]> {
  const matters = await findWithDecryption(
    em,
    LegalMatter,
    { tenantId: scope.tenantId, organizationId: scope.organizationId, caseId, deletedAt: null },
    { orderBy: { createdAt: 'asc' }, limit: CASE_DOCUMENTS_LIMIT },
    scope,
  )
  if (matters.length === 0) return []
  const titles = await loaders.loadTitles(Array.from(new Set(matters.map((matter) => matter.documentId))))
  return Promise.all(
    matters.map(async (matter) => {
      const summary = await loaders.loadSummary(matter.documentId)
      return {
        matterId: matter.id,
        documentId: matter.documentId,
        documentTitle: titles.get(matter.documentId) ?? null,
        reference: matter.reference,
        stage: normalizeLegalMatterStage(matter.stage),
        reviewedAt: summary.reviewedAt,
        openFindings: { ...summary.open },
        decidedFindings: summary.decided.applied + summary.decided.kept,
        updatedAt: matter.updatedAt ? matter.updatedAt.toISOString() : null,
      }
    }),
  )
}

/** Default loaders reading the Documents module's tables (FK ids only). */
export function createDocumentsLoaders(em: EntityManager, scope: LegalReviewScope): CaseDocumentLoaders {
  return {
    async loadTitles(documentIds) {
      const { Document } = await import('@open-mercato/documents/modules/documents/data/entities')
      const documents = await findWithDecryption(
        em,
        Document,
        { id: { $in: documentIds }, tenantId: scope.tenantId, organizationId: scope.organizationId, deletedAt: null },
        { fields: ['id', 'title'] },
        scope,
      )
      return new Map(documents.map((document) => [document.id, document.title]))
    },
    async loadSummary(documentId) {
      const { loadDocumentFindingSummary } = await import(
        '@open-mercato/documents/modules/documents/lib/findingSummary'
      )
      return loadDocumentFindingSummary(em, scope, documentId)
    },
  }
}
