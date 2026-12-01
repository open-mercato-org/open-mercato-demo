"use client"

import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import CompanyProspectDetail from '../../../../components/CompanyProspectDetail'

export default function ProspectCompanyDetailPage({ params }: { params?: { id?: string } }) {
  return (
    <Page>
      <PageBody>
        <CompanyProspectDetail companyId={typeof params?.id === 'string' ? params.id : null} />
      </PageBody>
    </Page>
  )
}
