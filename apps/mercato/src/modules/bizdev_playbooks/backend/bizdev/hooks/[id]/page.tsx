import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import { HookEditForm } from '../../../../components/HookForm'

export default function EditHookPage({ params }: { params?: { id?: string } }) {
  const id = params?.id
  if (!id) return null
  return (
    <Page>
      <PageBody>
        <HookEditForm id={id} />
      </PageBody>
    </Page>
  )
}
