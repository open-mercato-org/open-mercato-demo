import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import { ProjectEditForm } from '../../../../components/ProjectForm'

export default function DeliveryProjectEditPage({ params }: { params?: { id?: string } }) {
  const id = params?.id
  if (!id) return null
  return (
    <Page>
      <PageBody>
        <ProjectEditForm id={id} />
      </PageBody>
    </Page>
  )
}
