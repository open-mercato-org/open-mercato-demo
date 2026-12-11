import type { MessageObjectTypeDefinition } from '@open-mercato/shared/modules/messages/types'
import { MessageObjectDetail, MessageObjectPreview } from '@open-mercato/ui/backend/messages'

export const messageObjectTypes: MessageObjectTypeDefinition[] = [
  {
    module: 'nordis_demo',
    entityType: 'claim',
    messageTypes: ['default', 'messages.defaultWithObjects'],
    labelKey: 'nordis_demo.messageObjects.claim.title',
    icon: 'shield-check',
    PreviewComponent: MessageObjectPreview,
    DetailComponent: MessageObjectDetail,
    actions: [
      {
        id: 'view',
        labelKey: 'common.view',
        variant: 'outline',
        href: '/backend/warranty_claims/{entityId}',
      },
    ],
    loadPreview: async (entityId, ctx) => {
      if (typeof window !== 'undefined') return { title: 'Claim', subtitle: entityId }
      const { loadClaimMessagePreview } = await import('./lib/messageObjectPreviews')
      return loadClaimMessagePreview(entityId, ctx)
    },
  },
]

export default messageObjectTypes
