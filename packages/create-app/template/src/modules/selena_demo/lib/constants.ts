export const SELENA_DEMO_MODULE_ID = 'selena_demo'

export const SELENA_TENANT_NAME = 'Selena Demo'

export const SELENA_SEGMENT_FIELD_KEY = 'selena_segment'

export const SELENA_LANGUAGE_FIELD_KEY = 'selena_language'

export const SELENA_SEGMENTS = ['standard', 'strategic'] as const

export type SelenaSegment = typeof SELENA_SEGMENTS[number]

export const SELENA_COMPANY_ENTITY_ID = 'customers:customer_company_profile'

export const SELENA_PRODUCT_ENTITY_ID = 'catalog:catalog_product'

export const SELENA_DEMO_CURRENCY = 'EUR'

export type SelenaOrgKey = 'pl' | 'iberia' | 'ro'

export type SelenaOrgDefinition = {
  key: SelenaOrgKey
  name: string
  countries: readonly string[]
  warehouse: { code: string; name: string; city: string; country: string; postalCode: string; addressLine1: string; timezone: string }
}

export const SELENA_ORGS: readonly SelenaOrgDefinition[] = [
  {
    key: 'pl',
    name: 'Selena Polska',
    countries: ['PL'],
    warehouse: { code: 'WRO-1', name: 'Magazyn Wrocław', city: 'Wrocław', country: 'PL', postalCode: '54-203', addressLine1: 'ul. Strzegomska 2-4', timezone: 'Europe/Warsaw' },
  },
  {
    key: 'iberia',
    name: 'Selena Iberia',
    countries: ['PT', 'ES'],
    warehouse: { code: 'OPO-1', name: 'Armazém Porto', city: 'Porto', country: 'PT', postalCode: '4470-177', addressLine1: 'Rua da Indústria 120, Maia', timezone: 'Europe/Lisbon' },
  },
  {
    key: 'ro',
    name: 'Selena Romania',
    countries: ['RO'],
    warehouse: { code: 'CLJ-1', name: 'Depozit Cluj', city: 'Cluj-Napoca', country: 'RO', postalCode: '400394', addressLine1: 'Str. Fabricii 51', timezone: 'Europe/Bucharest' },
  },
]

export const SELENA_PRIMARY_ORG_KEY: SelenaOrgKey = 'pl'

export const SELENA_ROLE_TECHNICAL_ADVISOR = 'technical_advisor'

export const SELENA_ROLE_QUALITY_MANAGER = 'quality_manager'
export const SELENA_CLAIM_TASK_ENTITY_TYPE = 'warranty_claims:warranty_claim'

export const SELENA_ROLE_NAMES = ['admin', 'employee', SELENA_ROLE_TECHNICAL_ADVISOR, SELENA_ROLE_QUALITY_MANAGER] as const

export type SelenaDemoUserDefinition = {
  email: string
  name: string
  roles: readonly string[]
  passwordEnv: string
}

export const SELENA_ADMIN_USER: SelenaDemoUserDefinition = {
  email: 'admin@demo.selena.test',
  name: 'Selena Demo Admin',
  roles: ['admin'],
  passwordEnv: 'SELENA_DEMO_ADMIN_PASSWORD',
}

export const SELENA_DEMO_USERS: readonly SelenaDemoUserDefinition[] = [
  SELENA_ADMIN_USER,
  {
    email: 'doradca.techniczny@demo.selena.test',
    name: 'Doradca Techniczny',
    roles: [SELENA_ROLE_TECHNICAL_ADVISOR],
    passwordEnv: 'SELENA_DEMO_ADVISOR_PASSWORD',
  },
  {
    email: 'kierownik.jakosci@demo.selena.test',
    name: 'Kierownik Jakości',
    roles: [SELENA_ROLE_QUALITY_MANAGER],
    passwordEnv: 'SELENA_DEMO_QM_PASSWORD',
  },
]

export const SELENA_REJECTION_REASON_APPLICATION_ERROR = 'application_error'

export const SELENA_OWN_WORKFLOW_COMMANDS = [
  { commandId: 'selena_demo.claim.start_review', labelKey: 'selena_demo.workflow.commands.startReview' },
  { commandId: 'selena_demo.gate.prepare', labelKey: 'selena_demo.workflow.commands.gatePrepare' },
  { commandId: 'selena_demo.gate.evaluate', labelKey: 'selena_demo.workflow.commands.gateEvaluate' },
  { commandId: 'selena_demo.gate.record_block', labelKey: 'selena_demo.workflow.commands.gateRecordBlock' },
  { commandId: 'selena_demo.claim.apply_disposition', labelKey: 'selena_demo.workflow.commands.applyDisposition' },
  { commandId: 'selena_demo.customer_reply.record', labelKey: 'selena_demo.workflow.commands.recordReply' },
  { commandId: 'selena_demo.remedy.gate', labelKey: 'selena_demo.workflow.commands.remedyGate' },
  { commandId: 'selena_demo.remedy.execute', labelKey: 'selena_demo.workflow.commands.remedyExecute' },
  { commandId: 'selena_demo.goodwill.grant', labelKey: 'selena_demo.workflow.commands.goodwillGrant' },
  { commandId: 'selena_demo.credit_note.create', labelKey: 'selena_demo.workflow.commands.creditNote' },
  { commandId: 'selena_demo.replacement_order.create', labelKey: 'selena_demo.workflow.commands.replacementOrder' },
  { commandId: 'selena_demo.task.create', labelKey: 'selena_demo.workflow.commands.taskCreate' },
  { commandId: 'selena_demo.claim.closure_check', labelKey: 'selena_demo.workflow.commands.closureCheck' },
  { commandId: 'selena_demo.claim.close', labelKey: 'selena_demo.workflow.commands.claimClose' },
  { commandId: 'selena_demo.lot_alert.start', labelKey: 'selena_demo.workflow.commands.lotAlertStart' },
  { commandId: 'selena_demo.lot_alert.execute', labelKey: 'selena_demo.workflow.commands.lotAlertExecute' },
] as const

export const SELENA_OWN_WORKFLOW_COMMAND_FEATURES = ['selena_demo.claims.process'] as const

export const SELENA_WORKFLOW_SAFE_COMMAND_IDS = [
  ...SELENA_OWN_WORKFLOW_COMMANDS.map((command) => command.commandId),
  'warranty_claims.claim.transition',
  'warranty_claims.claim.comment',
  'warranty_claims.claim.escalate',
  'warranty_claims.claim.create_credit_memo',
  'warranty_claims.claim.create_replacement_order',
  'wms.lots.update',
] as const

export const SELENA_INTAKE_REF_PREFIX = 'selena-demo:'

export const SELENA_CLAIM_WORKFLOW_ID_PREFIX = 'selena_demo_claim_handling'

export function selenaClaimWorkflowId(orgKey: SelenaOrgKey): string {
  return `${SELENA_CLAIM_WORKFLOW_ID_PREFIX}_${orgKey}`
}

export const SELENA_CLAIM_WORKFLOW_IDS: readonly string[] = SELENA_ORGS.map((org) => selenaClaimWorkflowId(org.key))

export const SELENA_CLAIM_PROCESS_NAME = 'Selena claim handling'

export const SELENA_LOT_ALERT_WORKFLOW_ID = 'selena_demo_lot_quality_alert'

export const SELENA_LOT_ALERT_PROCESS_NAME = 'Selena lot quality alert'

export const SELENA_CLAIM_WORKFLOW_GRANTED_FEATURES = [
  'selena_demo.view',
  'selena_demo.claims.process',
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

export const SELENA_LOT_ALERT_WORKFLOW_GRANTED_FEATURES = [
  ...SELENA_CLAIM_WORKFLOW_GRANTED_FEATURES,
  'wms.manage_inventory',
] as const
