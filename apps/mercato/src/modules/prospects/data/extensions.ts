import type { EntityExtension } from '@open-mercato/shared/modules/entities'

const entityExtensions: EntityExtension[] = [
  {
    base: 'customers:customer_entity',
    extension: 'prospects:prospect_company_profile',
    join: { baseKey: 'id', extensionKey: 'customer_company_id' },
    table: 'prospect_company_profiles',
    cardinality: 'one-to-many',
    description: 'Prospect profile of a CRM company per BizDev strategy (source, discovery reason, research status).',
  },
]

export const extensions = entityExtensions
export default entityExtensions
