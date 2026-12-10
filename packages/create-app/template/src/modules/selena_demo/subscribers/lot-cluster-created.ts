import { handleClaimChangedForLotCluster, type SubscriberContext } from '../lib/lotClusterSubscriber'

export const metadata = {
  event: 'warranty_claims.claim.created',
  persistent: true,
  id: 'selena_demo:lot-cluster-created',
}

export default async function handle(payload: unknown, ctx: SubscriberContext): Promise<void> {
  await handleClaimChangedForLotCluster(payload, ctx)
}
