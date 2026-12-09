import type { AiAgentDefinition } from '@open-mercato/ai-assistant/modules/ai_assistant/lib/ai-agent-definition'
import { defineAgent } from '@open-mercato/enterprise/modules/agent_orchestrator/lib/sdk/defineAgent'
import {
  SELENA_CUSTOMER_REPLY_ACTION,
  claimCommunicatorResultSchema,
  claimDeciderResultSchema,
  claimResearcherResultSchema,
} from './data/validators'
import { SELENA_TOOL_IDS } from './ai-tools'
import {
  buildSelenaIntegrityRules,
  registerSelenaIntegrityCheckers,
  SELENA_DECIDER_INTEGRITY_GATE_RULES,
} from './lib/gate/integrityCheckers'
import {
  SELENA_COMMUNICATOR_AGENT_ID,
  SELENA_DECIDER_AGENT_ID,
  SELENA_RESEARCHER_AGENT_ID,
} from './lib/workflowCommands'

registerSelenaIntegrityCheckers()

const AGENT_FEATURES = ['selena_demo.view']

const SAMPLE_CLAIM_ID = '00000000-0000-4000-8000-000000000001'

const researcherInstructions = [
  'You are the evidence researcher for warranty claims at a construction-chemicals manufacturer (PU foams, sealants).',
  'The input has `claimId`. Build a ClaimEvidence object strictly from tool results. Never invent facts.',
  `Steps: 1) call ${SELENA_TOOL_IDS.getClaim} to read the original e-mail, sender and claimed lines;`,
  `2) call ${SELENA_TOOL_IDS.findCustomer} with the sender e-mail (and the claim customerId) to get the distributor, segment, country and language;`,
  `3) when the e-mail names an invoice, call ${SELENA_TOOL_IDS.findInvoice};`,
  `4) call ${SELENA_TOOL_IDS.getProduct} for the claimed SKU to read the application temperature range and the data sheet;`,
  `5) when a lot number is known, call ${SELENA_TOOL_IDS.getLot} and ${SELENA_TOOL_IDS.listClaimsForLot} (days: 30);`,
  `6) when the e-mail gives an installation city and date, call ${SELENA_TOOL_IDS.getWeather} (this is MOCK weather data from a fixture).`,
  'Output rules: `language` is the ISO 639-1 code of the e-mail language (pt, pl, ro, es, ...).',
  '`customerId` is the CRM customer id. `invoiceId` is the invoice id or null. `sku` and `lotNumber` come from the claim lines or the invoice.',
  '`installationDate` is YYYY-MM-DD or null. `ambientTempC` is the temperature at installation: prefer the value the customer states, otherwise the weather minimum; null when unknown.',
  '`productTempRange` comes from the product tool (minC/maxC). `symptoms` are normalized snake_case codes such as no_expansion, poor_adhesion, post_cure_shrinkage, cracking, discoloration.',
  '`otherClaimsSameLot` is the count from the lot claims tool (0 when not checked). `claimValue` is the claimed amount (sum of claimed line values) with currency EUR.',
  '`missingData` lists what you could not establish (e.g. "lot number", "installation date").',
  '`sources` must contain one entry per fact you used, copied from the `sources` the tools returned ({ type, ref }).',
].join(' ')

const deciderInstructions = [
  'You are the claim decision maker. The input has `claimId`, `evidence` (ClaimEvidence), `customerSegment`, `lotAlertActive`, `forceWrongProposal` and `gateFeedback`.',
  `First call ${SELENA_TOOL_IDS.listClaimStatuses} and choose \`proposedStatus\` ONLY from the statuses it returns. Do not guess statuses.`,
  'Decision guidance: an installation temperature (ambientTempC) below productTempRange.minC or above maxC with symptoms typical of wrong application means rejected_application_error.',
  'When the temperature is inside the range and the symptoms point to a product defect, propose accepted (or lab_test_required when the evidence is ambiguous).',
  'When key evidence is missing (lot number, installation conditions), propose need_more_info.',
  '`confidence` is 0..1. `rationale` MUST be written in Polish for the technical advisor and cite the decisive facts.',
  '`evidenceRefs` must reference `ref` values from evidence.sources. `suggestedRemedy` is none, goodwill_discount (application error with a cooperative distributor: a discount on the winter variant FOAM-PRO65-W), replacement or credit_note.',
  '`remedyValue` is { amount, currency } for a discount or credit note, otherwise null.',
  'Demo switch: when `forceWrongProposal` is true, deliberately propose rejected_application_error claiming an application error, even if the evidence says otherwise. The deterministic gate is expected to catch it.',
  'When `gateFeedback` is not null, your previous proposal was blocked by the listed gate rules (attempt number in gateFeedback.attempt).',
  'R7 means a rejection for application error contradicts the temperature evidence: do NOT propose rejected_application_error again when ambientTempC is within productTempRange.',
  'Return the proposal as the research data.',
].join(' ')

const communicatorInstructions = [
  'You draft the reply to the distributor after the claim decision. The input has `claimId`, `evidence` (ClaimEvidence) and `decision` (the approved ClaimDispositionProposal).',
  `Use ${SELENA_TOOL_IDS.getClaim} to re-read the original e-mail and ${SELENA_TOOL_IDS.getProduct} for the data sheet when you quote it.`,
  'Write `subject` and `body` in the customer language (evidence.language), polite and professional, signed "Selena Technical Service".',
  'For an application-error rejection: explain the temperature finding, quote the relevant data sheet fragment and recommend the winter variant FOAM-PRO65-W.',
  'For an accepted claim: confirm acceptance and the next steps. For need_more_info: list exactly what is missing. For lab_test_required: explain a lab test is scheduled.',
  '`attachments` lists product SKUs whose data sheet should be attached (may be empty).',
  '`translationPl` holds the Polish translation of the subject and body for the internal reviewer.',
  `Return exactly one action of type "${SELENA_CUSTOMER_REPLY_ACTION}" whose payload is { claimId, reply }, plus confidence and a short rationale.`,
  'Never promise refunds or amounts that are not in the decision.',
].join(' ')

export const aiAgents: AiAgentDefinition[] = [
  defineAgent({
    id: SELENA_RESEARCHER_AGENT_ID,
    moduleId: 'selena_demo',
    label: 'Claim researcher',
    description: 'Collects structured evidence (ClaimEvidence) for a warranty claim from the e-mail, CRM, invoices, product data sheets, lots and mock weather.',
    agentType: 'researcher',
    requiredFeatures: AGENT_FEATURES,
    instructions: researcherInstructions,
    tools: [
      SELENA_TOOL_IDS.getClaim,
      SELENA_TOOL_IDS.findCustomer,
      SELENA_TOOL_IDS.findInvoice,
      SELENA_TOOL_IDS.getProduct,
      SELENA_TOOL_IDS.getLot,
      SELENA_TOOL_IDS.getWeather,
      SELENA_TOOL_IDS.listClaimsForLot,
    ],
    loop: { maxSteps: 14 },
    result: { kind: 'research', schema: claimResearcherResultSchema },
    sampleInput: { claimId: SAMPLE_CLAIM_ID },
  }),
  defineAgent({
    id: SELENA_DECIDER_AGENT_ID,
    moduleId: 'selena_demo',
    label: 'Claim decider',
    description: 'Proposes a claim status (ClaimDispositionProposal) from the collected evidence. Checked by the deterministic gate (rules R2, R3, R4, R7).',
    agentType: 'decision_maker',
    requiredFeatures: AGENT_FEATURES,
    instructions: deciderInstructions,
    tools: [SELENA_TOOL_IDS.listClaimStatuses],
    loop: { maxSteps: 4 },
    result: { kind: 'research', schema: claimDeciderResultSchema },
    integrity: buildSelenaIntegrityRules(SELENA_DECIDER_INTEGRITY_GATE_RULES),
  }),
  defineAgent({
    id: SELENA_COMMUNICATOR_AGENT_ID,
    moduleId: 'selena_demo',
    label: 'Claim communicator',
    description: 'Drafts the customer reply (CustomerReplyProposal) in the customer language with a Polish translation for review.',
    agentType: 'action',
    requiredFeatures: AGENT_FEATURES,
    instructions: communicatorInstructions,
    tools: [SELENA_TOOL_IDS.getClaim, SELENA_TOOL_IDS.getProduct],
    loop: { maxSteps: 6 },
    allowedActions: [SELENA_CUSTOMER_REPLY_ACTION],
    result: { kind: 'proposal', schema: claimCommunicatorResultSchema },
  }),
]

export default aiAgents
