import type { CustomEntitySpec, CustomFieldDefinition } from '@open-mercato/shared/modules/entities'
import { NORDIS_LANGUAGE_FIELD_KEY, NORDIS_SEGMENT_FIELD_KEY, NORDIS_SEGMENTS } from './lib/constants'

const companyFields = [
  {
    key: NORDIS_SEGMENT_FIELD_KEY,
    kind: 'select',
    label: 'Customer segment',
    description: 'Demo segment used by the claim gate (strategic customers always need human approval).',
    options: NORDIS_SEGMENTS.map((value) => ({ value, label: value === 'strategic' ? 'Strategic' : 'Standard' })),
    defaultValue: 'standard',
    filterable: true,
    formEditable: true,
    listVisible: true,
  },
  {
    key: NORDIS_LANGUAGE_FIELD_KEY,
    kind: 'select',
    label: 'Correspondence language',
    description: 'Language used for customer replies in the Nordis demo.',
    options: [
      { value: 'pl', label: 'Polski' },
      { value: 'pt', label: 'Português' },
      { value: 'ro', label: 'Română' },
      { value: 'es', label: 'Español' },
      { value: 'en', label: 'English' },
    ],
    filterable: true,
    formEditable: true,
  },
] satisfies CustomFieldDefinition[]

export const entities: CustomEntitySpec[] = [
  {
    id: 'customers:customer_company_profile',
    label: 'Customer Company',
    description: 'Nordis demo fields on CRM companies.',
    showInSidebar: false,
    fields: companyFields,
  },
]

export default entities
