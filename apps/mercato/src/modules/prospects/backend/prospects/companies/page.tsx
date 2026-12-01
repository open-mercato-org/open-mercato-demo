import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import CompaniesTable from '../../../components/CompaniesTable'

export default function ProspectCompaniesPage() {
  return (
    <Page>
      <PageBody>
        <CompaniesTable />
      </PageBody>
    </Page>
  )
}
