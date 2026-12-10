import { handleClaimChangedForLotCluster, type SubscriberContext } from '../lib/lotClusterSubscriber'

export const metadata = {
  event: 'warranty_claims.claim.status_changed',
  persistent: true,
  id: 'selena_demo:lot-cluster-status',
}

export default async function handle(payload: unknown, ctx: SubscriberContext): Promise<void> {
  await handleClaimChangedForLotCluster(payload, ctx)
}
