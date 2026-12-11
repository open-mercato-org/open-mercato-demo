import { NORDIS_DEMO_USERS } from './constants'

export class NordisDemoPasswordsMissingError extends Error {
  constructor(public readonly missing: string[]) {
    super(`[internal] Missing Nordis demo user passwords: set ${missing.join(', ')} in the environment (see apps/mercato/.env.example).`)
    this.name = 'NordisDemoPasswordsMissingError'
  }
}

export type EnvLookup = Record<string, string | undefined>

export function resolveNordisDemoPasswords(env: EnvLookup = process.env): Map<string, string> {
  const passwords = new Map<string, string>()
  const missing: string[] = []
  for (const user of NORDIS_DEMO_USERS) {
    const value = env[user.passwordEnv]?.trim()
    if (!value) {
      missing.push(user.passwordEnv)
      continue
    }
    passwords.set(user.email, value)
  }
  if (missing.length > 0) throw new NordisDemoPasswordsMissingError(missing)
  return passwords
}
