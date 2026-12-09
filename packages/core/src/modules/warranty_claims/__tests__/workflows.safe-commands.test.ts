/** @jest-environment node */

import { listWorkflowSafeCommands } from '@open-mercato/core/modules/workflows/lib/workflow-safe-commands'
import { features as warrantyFeatures } from '../acl'
import { features as salesFeatures } from '../../sales/acl'
import en from '../i18n/en.json'
import pl from '../i18n/pl.json'
import workflowsConfig from '../workflows'

const expected: Record<string, string[]> = {
  'warranty_claims.claim.transition': ['warranty_claims.claim.manage'],
  'warranty_claims.claim.comment': ['warranty_claims.claim.manage'],
  'warranty_claims.claim.escalate': ['warranty_claims.claim.manage'],
  'warranty_claims.claim.create_credit_memo': ['warranty_claims.claim.manage', 'sales.credit_memos.manage'],
  'warranty_claims.claim.create_replacement_order': ['warranty_claims.claim.manage', 'sales.orders.manage'],
}

describe('warranty_claims workflow-safe commands', () => {
  const registered = listWorkflowSafeCommands().filter((command) => command.commandId.startsWith('warranty_claims.'))

  it('registers exactly the declared claim commands with their manage features', () => {
    const byId = Object.fromEntries(registered.map((command) => [command.commandId, [...command.requiredFeatures]]))
    expect(byId).toEqual(expected)
  })

  it('never opts into the grandfather clause', () => {
    for (const command of registered) expect(command.defaultEnabled).toBeUndefined()
  })

  it('declares only features that exist in the owning ACL files', () => {
    const known = new Set([...warrantyFeatures, ...salesFeatures].map((feature) => feature.id))
    for (const command of registered) {
      for (const feature of command.requiredFeatures) expect(known.has(feature)).toBe(true)
    }
  })

  it('ships an en and pl label for every command', () => {
    const enDict = en as Record<string, string>
    const plDict = pl as Record<string, string>
    for (const command of registered) {
      expect(command.labelKey).toBeTruthy()
      expect(enDict[command.labelKey as string]).toBeTruthy()
      expect(plDict[command.labelKey as string]).toBeTruthy()
    }
  })

  it('exposes a module workflows config without shipped definitions', () => {
    expect(workflowsConfig.moduleId).toBe('warranty_claims')
    expect(workflowsConfig.workflows).toEqual([])
  })
})
