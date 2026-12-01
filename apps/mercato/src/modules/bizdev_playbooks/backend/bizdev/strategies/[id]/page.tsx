import { Page, PageBody } from '@open-mercato/ui/backend/Page'
import { StrategyDetail } from '../../../../components/StrategyDetail'

export default function StrategyDetailPage({ params }: { params?: { id?: string } }) {
  const id = params?.id
  if (!id) return null
  return (
    <Page>
      <PageBody>
        <StrategyDetail id={id} />
      </PageBody>
    </Page>
  )
}
