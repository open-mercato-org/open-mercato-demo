"use client"

import { useSearchParams } from 'next/navigation'
import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import { LegalCaseCreateForm } from '../../../../components/LegalCaseForm'

export default function CreateLegalCasePage() {
  const searchParams = useSearchParams()
  return (
    <Page>
      <PageBody>
        <LegalCaseCreateForm
          clientCompanyId={searchParams?.get('clientCompanyId')}
          sourceInteractionId={searchParams?.get('sourceInteractionId')}
        />
      </PageBody>
    </Page>
  )
}
