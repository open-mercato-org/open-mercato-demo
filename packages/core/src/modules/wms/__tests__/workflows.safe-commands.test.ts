/** @jest-environment node */

import { listWorkflowSafeCommands } from '@open-mercato/core/modules/workflows/lib/workflow-safe-commands'
import { features } from '../acl'
import en from '../i18n/en.json'
import pl from '../i18n/pl.json'
import workflowsConfig from '../workflows'

describe('wms workflow-safe commands', () => {
  const registered = listWorkflowSafeCommands().filter((command) => command.commandId.startsWith('wms.'))

  it('registers only the lot update with the inventory manage feature', () => {
    expect(registered.map((command) => [command.commandId, [...command.requiredFeatures]])).toEqual([
      ['wms.lots.update', ['wms.manage_inventory']],
    ])
  })

  it('never opts into the grandfather clause', () => {
    for (const command of registered) expect(command.defaultEnabled).toBeUndefined()
  })

  it('declares an existing ACL feature and localized labels', () => {
    const known = new Set(features.map((feature) => feature.id))
    const enDict = en as Record<string, string>
    const plDict = pl as Record<string, string>
    for (const command of registered) {
      for (const feature of command.requiredFeatures) expect(known.has(feature)).toBe(true)
      expect(enDict[command.labelKey as string]).toBeTruthy()
      expect(plDict[command.labelKey as string]).toBeTruthy()
    }
  })

  it('exposes a module workflows config without shipped definitions', () => {
    expect(workflowsConfig.moduleId).toBe('wms')
    expect(workflowsConfig.workflows).toEqual([])
  })
})
