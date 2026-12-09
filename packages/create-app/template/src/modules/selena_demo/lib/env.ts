import { SELENA_DEMO_USERS } from './constants'

export class SelenaDemoPasswordsMissingError extends Error {
  constructor(public readonly missing: string[]) {
    super(`[internal] Missing Selena demo user passwords: set ${missing.join(', ')} in the environment (see apps/mercato/.env.example).`)
    this.name = 'SelenaDemoPasswordsMissingError'
  }
}

export type EnvLookup = Record<string, string | undefined>

export function resolveSelenaDemoPasswords(env: EnvLookup = process.env): Map<string, string> {
  const passwords = new Map<string, string>()
  const missing: string[] = []
  for (const user of SELENA_DEMO_USERS) {
    const value = env[user.passwordEnv]?.trim()
    if (!value) {
      missing.push(user.passwordEnv)
      continue
    }
    passwords.set(user.email, value)
  }
  if (missing.length > 0) throw new SelenaDemoPasswordsMissingError(missing)
  return passwords
}
