export const NORDIS_DEMO_MODULE_ID = 'nordis_demo'

export const NORDIS_TENANT_NAME = 'Nordis Demo'

export const NORDIS_SEGMENT_FIELD_KEY = 'nordis_segment'

export const NORDIS_LANGUAGE_FIELD_KEY = 'nordis_language'

export const NORDIS_SEGMENTS = ['standard', 'strategic'] as const

export type NordisSegment = typeof NORDIS_SEGMENTS[number]

export const NORDIS_COMPANY_ENTITY_ID = 'customers:customer_company_profile'

export const NORDIS_PRODUCT_ENTITY_ID = 'catalog:catalog_product'

export const NORDIS_DEMO_CURRENCY = 'EUR'

export type NordisOrgKey = 'pl' | 'iberia' | 'ro'

export type NordisOrgDefinition = {
  key: NordisOrgKey
  name: string
  countries: readonly string[]
  warehouse: { code: string; name: string; city: string; country: string; postalCode: string; addressLine1: string; timezone: string }
}

export const NORDIS_ORGS: readonly NordisOrgDefinition[] = [
  {
    key: 'pl',
    name: 'Nordis Polska',
    countries: ['PL'],
    warehouse: { code: 'WRO-1', name: 'Magazyn Wrocław', city: 'Wrocław', country: 'PL', postalCode: '54-203', addressLine1: 'ul. Strzegomska 2-4', timezone: 'Europe/Warsaw' },
  },
  {
    key: 'iberia',
    name: 'Nordis Iberia',
    countries: ['PT', 'ES'],
    warehouse: { code: 'OPO-1', name: 'Armazém Porto', city: 'Porto', country: 'PT', postalCode: '4470-177', addressLine1: 'Rua da Indústria 120, Maia', timezone: 'Europe/Lisbon' },
  },
  {
    key: 'ro',
    name: 'Nordis Romania',
    countries: ['RO'],
    warehouse: { code: 'CLJ-1', name: 'Depozit Cluj', city: 'Cluj-Napoca', country: 'RO', postalCode: '400394', addressLine1: 'Str. Fabricii 51', timezone: 'Europe/Bucharest' },
  },
]

export const NORDIS_PRIMARY_ORG_KEY: NordisOrgKey = 'pl'

export const NORDIS_ROLE_TECHNICAL_ADVISOR = 'technical_advisor'

export const NORDIS_ROLE_QUALITY_MANAGER = 'quality_manager'
export const NORDIS_CLAIM_TASK_ENTITY_TYPE = 'warranty_claims:warranty_claim'

export const NORDIS_ROLE_NAMES = ['admin', 'employee', NORDIS_ROLE_TECHNICAL_ADVISOR, NORDIS_ROLE_QUALITY_MANAGER] as const

export type NordisDemoUserDefinition = {
  email: string
  name: string
  roles: readonly string[]
  passwordEnv: string
}

export const NORDIS_ADMIN_USER: NordisDemoUserDefinition = {
  email: 'admin@demo.nordis.test',
  name: 'Nordis Demo Admin',
  roles: ['admin'],
  passwordEnv: 'NORDIS_DEMO_ADMIN_PASSWORD',
}

export const NORDIS_DEMO_USERS: readonly NordisDemoUserDefinition[] = [
  NORDIS_ADMIN_USER,
  {
    email: 'doradca.techniczny@demo.nordis.test',
    name: 'Doradca Techniczny',
    roles: [NORDIS_ROLE_TECHNICAL_ADVISOR],
    passwordEnv: 'NORDIS_DEMO_ADVISOR_PASSWORD',
  },
  {
    email: 'kierownik.jakosci@demo.nordis.test',
    name: 'Kierownik Jakości',
    roles: [NORDIS_ROLE_QUALITY_MANAGER],
    passwordEnv: 'NORDIS_DEMO_QM_PASSWORD',
  },
]

export const NORDIS_REJECTION_REASON_APPLICATION_ERROR = 'application_error'

export const NORDIS_OWN_WORKFLOW_COMMANDS = [
  { commandId: 'nordis_demo.claim.start_review', labelKey: 'nordis_demo.workflow.commands.startReview' },
  { commandId: 'nordis_demo.gate.prepare', labelKey: 'nordis_demo.workflow.commands.gatePrepare' },
  { commandId: 'nordis_demo.gate.evaluate', labelKey: 'nordis_demo.workflow.commands.gateEvaluate' },
  { commandId: 'nordis_demo.gate.record_block', labelKey: 'nordis_demo.workflow.commands.gateRecordBlock' },
  { commandId: 'nordis_demo.claim.apply_disposition', labelKey: 'nordis_demo.workflow.commands.applyDisposition' },
  { commandId: 'nordis_demo.customer_reply.record', labelKey: 'nordis_demo.workflow.commands.recordReply' },
  { commandId: 'nordis_demo.remedy.gate', labelKey: 'nordis_demo.workflow.commands.remedyGate' },
  { commandId: 'nordis_demo.remedy.execute', labelKey: 'nordis_demo.workflow.commands.remedyExecute' },
  { commandId: 'nordis_demo.goodwill.grant', labelKey: 'nordis_demo.workflow.commands.goodwillGrant' },
  { commandId: 'nordis_demo.credit_note.create', labelKey: 'nordis_demo.workflow.commands.creditNote' },
  { commandId: 'nordis_demo.replacement_order.create', labelKey: 'nordis_demo.workflow.commands.replacementOrder' },
  { commandId: 'nordis_demo.task.create', labelKey: 'nordis_demo.workflow.commands.taskCreate' },
  { commandId: 'nordis_demo.claim.closure_check', labelKey: 'nordis_demo.workflow.commands.closureCheck' },
  { commandId: 'nordis_demo.claim.close', labelKey: 'nordis_demo.workflow.commands.claimClose' },
  { commandId: 'nordis_demo.lot_alert.start', labelKey: 'nordis_demo.workflow.commands.lotAlertStart' },
  { commandId: 'nordis_demo.lot_alert.execute', labelKey: 'nordis_demo.workflow.commands.lotAlertExecute' },
] as const

export const NORDIS_OWN_WORKFLOW_COMMAND_FEATURES = ['nordis_demo.claims.process'] as const

export const NORDIS_WORKFLOW_SAFE_COMMAND_IDS = [
  ...NORDIS_OWN_WORKFLOW_COMMANDS.map((command) => command.commandId),
  'warranty_claims.claim.transition',
  'warranty_claims.claim.comment',
  'warranty_claims.claim.escalate',
  'warranty_claims.claim.create_credit_memo',
  'warranty_claims.claim.create_replacement_order',
  'wms.lots.update',
] as const

export const NORDIS_INTAKE_REF_PREFIX = 'nordis-demo:'

export const NORDIS_CLAIM_WORKFLOW_ID_PREFIX = 'nordis_demo_claim_handling'

export function nordisClaimWorkflowId(orgKey: NordisOrgKey): string {
  return `${NORDIS_CLAIM_WORKFLOW_ID_PREFIX}_${orgKey}`
}

export const NORDIS_CLAIM_WORKFLOW_IDS: readonly string[] = NORDIS_ORGS.map((org) => nordisClaimWorkflowId(org.key))

export const NORDIS_CLAIM_PROCESS_NAME = 'Nordis claim handling'

export const NORDIS_LOT_ALERT_WORKFLOW_ID = 'nordis_demo_lot_quality_alert'

export const NORDIS_LOT_ALERT_PROCESS_NAME = 'Nordis lot quality alert'

export const NORDIS_CLAIM_WORKFLOW_GRANTED_FEATURES = [
  'nordis_demo.view',
  'nordis_demo.claims.process',
  'warranty_claims.claim.view',
  'warranty_claims.claim.manage',
  'customers.companies.view',
  'customers.people.view',
  'catalog.products.view',
  'sales.orders.view',
  'wms.view',
  'attachments.view',
  'agent_orchestrator.agents.view',
] as const

export const NORDIS_LOT_ALERT_WORKFLOW_GRANTED_FEATURES = [
  ...NORDIS_CLAIM_WORKFLOW_GRANTED_FEATURES,
  'wms.manage_inventory',
] as const
