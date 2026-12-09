import type { CustomEntitySpec, CustomFieldDefinition } from '@open-mercato/shared/modules/entities'
import { SELENA_LANGUAGE_FIELD_KEY, SELENA_SEGMENT_FIELD_KEY, SELENA_SEGMENTS } from './lib/constants'

const companyFields = [
  {
    key: SELENA_SEGMENT_FIELD_KEY,
    kind: 'select',
    label: 'Customer segment',
    description: 'Demo segment used by the claim gate (strategic customers always need human approval).',
    options: SELENA_SEGMENTS.map((value) => ({ value, label: value === 'strategic' ? 'Strategic' : 'Standard' })),
    defaultValue: 'standard',
    filterable: true,
    formEditable: true,
    listVisible: true,
  },
  {
    key: SELENA_LANGUAGE_FIELD_KEY,
    kind: 'select',
    label: 'Correspondence language',
    description: 'Language used for customer replies in the Selena demo.',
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
    description: 'Selena demo fields on CRM companies.',
    showInSidebar: false,
    fields: companyFields,
  },
]

export default entities
