import type { ModuleEncryptionMap } from '@open-mercato/shared/modules/encryption'
import { PROSPECT_TEAM_CONNECTION_ENTITY_ID } from './data/constants'

export const defaultEncryptionMaps: ModuleEncryptionMap[] = [
  {
    entityId: PROSPECT_TEAM_CONNECTION_ENTITY_ID,
    fields: [{ field: 'full_name' }, { field: 'profile_url' }, { field: 'position' }],
  },
]

export default defaultEncryptionMaps
