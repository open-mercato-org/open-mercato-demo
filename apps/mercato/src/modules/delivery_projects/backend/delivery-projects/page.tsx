import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import ProjectsTable from '../../components/ProjectsTable'

export default function DeliveryProjectsListPage() {
  return (
    <Page>
      <PageBody>
        <ProjectsTable />
      </PageBody>
    </Page>
  )
}
