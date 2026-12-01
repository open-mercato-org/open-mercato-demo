import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import { OutreachWorkspace } from '../../../../components/OutreachWorkspace'

export default function OutreachProspectPage({ params }: { params?: { id?: string } }) {
  const id = params?.id
  if (!id) return null
  return (
    <Page>
      <PageBody>
        <OutreachWorkspace prospectId={id} />
      </PageBody>
    </Page>
  )
}
