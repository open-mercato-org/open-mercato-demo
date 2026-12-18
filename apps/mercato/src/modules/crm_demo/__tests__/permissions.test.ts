import {
  MAX_PERMISSIONS,
  PERMISSION_GROUPS,
  TARGET_COUNT,
  applyPermissionOverrides,
  countPermissions,
  findTargetKey,
  initialPermissionUsers,
  toggleRight,
} from '../lib/permissionsModel'

describe('crm_demo permissions model', () => {
  const users = initialPermissionUsers()
  const byName = (name: string) => {
    const user = users.find((entry) => entry.name === name)
    if (!user) throw new Error(`missing ${name}`)
    return user
  }

  it('has 10 users and 8 groups × 5 targets', () => {
    expect(users).toHaveLength(10)
    expect(PERMISSION_GROUPS).toHaveLength(8)
    expect(TARGET_COUNT).toBe(40)
    expect(MAX_PERMISSIONS).toBe(80)
  })

  it('matches the prototype counts', () => {
    expect(users.map((user) => countPermissions(user.rights))).toEqual([34, 79, 28, 42, 31, 26, 57, 49, 23, 12])
  })

  it('lets Alex view but not edit the Q-1045 total, and grants edit on that cell only', () => {
    const alex = byName('Alex Morgan')
    const q1045 = findTargetKey('cells', 'Q-1045 · Total before VAT')
    const q1044 = findTargetKey('cells', 'Q-1044 · Total before VAT')
    expect(alex.rights[q1045]).toBe(1)
    const next = toggleRight(alex.rights, q1045, 2, true)
    expect(countPermissions(next)).toBe(35)
    expect(next[q1045]).toBe(2)
    expect(next[q1044]).toBe(alex.rights[q1044])
  })

  it('clears edit when view is unchecked and sets view when edit is checked', () => {
    const rights = byName('Eva Kowalski').rights
    const key = findTargetKey('deals', 'Company')
    expect(rights[key]).toBe(2)
    expect(toggleRight(rights, key, 1, false)[key]).toBe(0)
    const cleared = toggleRight(rights, key, 1, false)
    expect(toggleRight(cleared, key, 2, true)[key]).toBe(2)
  })

  it('applies stored per-user overrides only to that user', () => {
    const alex = byName('Alex Morgan')
    const q1045 = findTargetKey('cells', 'Q-1045 · Total before VAT')
    const applied = applyPermissionOverrides({ [alex.id]: toggleRight(alex.rights, q1045, 2, true), unknown: [1] })
    expect(countPermissions(applied[0].rights)).toBe(35)
    expect(countPermissions(applied[1].rights)).toBe(79)
  })
})
