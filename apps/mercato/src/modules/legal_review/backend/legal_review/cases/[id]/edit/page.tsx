import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import { LegalCaseEditForm } from '../../../../../components/LegalCaseForm'

export default function EditLegalCasePage({ params }: { params?: { id?: string } }) {
  const id = params?.id
  if (!id) return null
  return (
    <Page>
      <PageBody>
        <LegalCaseEditForm id={id} />
      </PageBody>
    </Page>
  )
}
