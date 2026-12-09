import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import ConnectionsTable from '../../../components/ConnectionsTable'

export default function ProspectConnectionsPage() {
  return (
    <Page>
      <PageBody>
        <ConnectionsTable />
      </PageBody>
    </Page>
  )
}
