"use client"

import * as React from 'react'
import { Button } from '@open-mercato/ui/primitives/button'
import { Label } from '@open-mercato/ui/primitives/label'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@open-mercato/ui/primitives/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@open-mercato/ui/primitives/select'
import { ComboboxInput } from '@open-mercato/ui/backend/inputs/ComboboxInput'
import { apiCall, apiCallOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { flash } from '@open-mercato/ui/backend/FlashMessages'
import { useGuardedMutation } from '@open-mercato/ui/backend/injection/useGuardedMutation'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { LEGAL_AGREEMENT_TYPES, type LegalAgreementType } from '../data/validators'
import { caseDocumentsApiPath, documentSearchPath, readDocumentOptions, type PickerOption } from '../lib/caseClient'

type AttachDocumentDialogProps = {
  caseId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  onAttached: () => void
}

async function loadDocumentOptions(query?: string): Promise<PickerOption[]> {
  try {
    const call = await apiCall<unknown>(documentSearchPath(query ?? ''), { headers: { 'x-om-forbidden-redirect': '0' } })
    return call.ok ? readDocumentOptions(call.result) : []
  } catch {
    return []
  }
}

export function AttachDocumentDialog({ caseId, open, onOpenChange, onAttached }: AttachDocumentDialogProps) {
  const t = useT()
  const idPrefix = React.useId()
  const [documentId, setDocumentId] = React.useState('')
  const [agreementType, setAgreementType] = React.useState<LegalAgreementType>('mutual_nda')
  const [isSubmitting, setIsSubmitting] = React.useState(false)
  const contextId = `legal-review-attach:${caseId}`
  const { runMutation, retryLastMutation } = useGuardedMutation<{
    formId: string
    resourceKind: string
    resourceId: string
    retryLastMutation: () => Promise<boolean>
  }>({ contextId, blockedMessage: t('ui.forms.flash.saveBlocked', 'Save blocked by validation') })

  React.useEffect(() => {
    if (open) {
      setDocumentId('')
      setAgreementType('mutual_nda')
    }
  }, [open])

  const canSubmit = documentId.length > 0 && !isSubmitting

  const submit = React.useCallback(async () => {
    if (!canSubmit) return
    setIsSubmitting(true)
    const payload = { documentId, agreementType }
    try {
      await runMutation({
        operation: () => apiCallOrThrow<unknown>(
          caseDocumentsApiPath(caseId),
          { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(payload) },
          { errorMessage: t('legal_review.cases.attach.error', 'Could not attach the document') },
        ),
        context: { formId: contextId, resourceKind: 'legal_review.case', resourceId: caseId, retryLastMutation },
        mutationPayload: payload,
      })
      flash(t('legal_review.cases.attach.success', 'Document attached to the case'), 'success')
      onAttached()
      onOpenChange(false)
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : t('legal_review.cases.attach.error', 'Could not attach the document')
      flash(message, 'error')
    } finally {
      setIsSubmitting(false)
    }
  }, [agreementType, canSubmit, caseId, contextId, documentId, onAttached, onOpenChange, retryLastMutation, runMutation, t])

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!isSubmitting) onOpenChange(next) }}>
      <DialogContent
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault()
            void submit()
          }
          if (event.key === 'Escape' && !isSubmitting) onOpenChange(false)
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('legal_review.cases.attach.title', 'Attach document')}</DialogTitle>
          <DialogDescription>
            {t('legal_review.cases.attach.description', 'The document joins the case and waits for its AI review.')}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
          data-testid="legal-case-attach-form"
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${idPrefix}-document`}>{t('legal_review.cases.attach.document', 'Document')} *</Label>
            <ComboboxInput
              id={`${idPrefix}-document`}
              value={documentId}
              onChange={setDocumentId}
              loadSuggestions={loadDocumentOptions}
              placeholder={t('legal_review.cases.attach.documentPlaceholder', 'Search documents')}
              allowCustomValues={false}
              disabled={isSubmitting}
              autoFocus
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label>{t('legal_review.start.agreementType', 'Agreement type')}</Label>
            <Select value={agreementType} onValueChange={(value) => setAgreementType(value as LegalAgreementType)} disabled={isSubmitting}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {LEGAL_AGREEMENT_TYPES.map((type) => (
                  <SelectItem key={type} value={type}>{t(`legal_review.agreementType.${type}`, type)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              {t('legal_review.start.cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={!canSubmit} data-testid="legal-case-attach-submit">
              {t('legal_review.cases.attach.submit', 'Attach')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
