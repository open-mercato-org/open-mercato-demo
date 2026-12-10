import { agentLabel, commandLabel, formatElapsed, humanizeKey, normalizeToolName, ruleCode, statusPresentation, toolLabel } from '../components/labels'

describe('selena ui labels', () => {
  it('strips module prefixes from tool ids', () => {
    expect(normalizeToolName('selena_demo__get_claim')).toBe('get_claim')
    expect(normalizeToolName('selena_demo.get_weather')).toBe('get_weather')
    expect(toolLabel('selena_demo__find_invoice').fallback).toBe('Checked the invoice')
  })

  it('humanizes unknown keys', () => {
    expect(humanizeKey('r8_auto_execution_allowed')).toBe('R8 auto execution allowed')
    expect(humanizeKey('proposedStatus')).toBe('Proposed status')
    expect(humanizeKey('crm_lookup')).toBe('CRM lookup')
  })

  it('maps agents, commands and rules', () => {
    expect(agentLabel('selena_demo.claim_researcher').fallback).toBe('Claim researcher')
    expect(commandLabel('warranty_claims.claim.create').fallback).toBe('Claim created from the e-mail')
    expect(commandLabel('warranty_claims.claim.create').key).toBe('selena_demo.ui.commands.warranty_claims_claim_create')
    expect(ruleCode('r8_auto_execution_allowed')).toBe('R8')
    expect(ruleCode('selena.application_temperature')).toBeNull()
  })

  it('never shows raw enum values', () => {
    expect(statusPresentation('task', 'PENDING')).toEqual({ variant: 'warning', label: { key: 'selena_demo.ui.status.task.pending', fallback: 'Waiting for a person' } })
    expect(statusPresentation('run', 'weird_state').label.fallback).toBe('Weird state')
  })

  it('formats elapsed time', () => {
    expect(formatElapsed(22100)).toBe('22s')
    expect(formatElapsed(65000)).toBe('1m 05s')
    expect(formatElapsed(null)).toBeNull()
  })
})
