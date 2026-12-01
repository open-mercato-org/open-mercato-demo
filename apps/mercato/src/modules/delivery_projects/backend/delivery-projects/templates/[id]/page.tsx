import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import { TemplateEditForm } from '../../../../components/TemplateForm'

export default function MilestoneTemplateEditPage({ params }: { params?: { id?: string } }) {
  const id = params?.id
  if (!id) return null
  return (
    <Page>
      <PageBody>
        <TemplateEditForm id={id} />
      </PageBody>
    </Page>
  )
}
