import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import { LegalCaseDetail } from '../../../../components/LegalCaseDetail'

export default function LegalCaseDetailPage({ params }: { params?: { id?: string } }) {
  const id = params?.id
  if (!id) return null
  return (
    <Page>
      <PageBody>
        <LegalCaseDetail id={id} />
      </PageBody>
    </Page>
  )
}
