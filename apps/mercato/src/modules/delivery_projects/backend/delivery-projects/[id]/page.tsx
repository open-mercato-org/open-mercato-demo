import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import { ProjectDetail } from '../../../components/ProjectDetail'

export default function DeliveryProjectDetailPage({ params }: { params?: { id?: string } }) {
  const id = params?.id
  if (!id) return null
  return (
    <Page>
      <PageBody>
        <ProjectDetail id={id} />
      </PageBody>
    </Page>
  )
}
