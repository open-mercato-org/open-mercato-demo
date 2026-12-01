import { parseBooleanToken } from '@open-mercato/shared/lib/boolean'

export const BIZDEV_AUTO_START_ENV = 'OM_BIZDEV_AUTO_START'

type EnvLike = Record<string, string | undefined>

export function resolveBizdevAutoStart(env: EnvLike = process.env): boolean {
  const explicit = parseBooleanToken(env[BIZDEV_AUTO_START_ENV])
  if (explicit !== null) return explicit
  if (parseBooleanToken(env.OM_BIZDEV_TEST_DOUBLES) === true) return false
  return parseBooleanToken(env.OM_INTEGRATION_TEST) !== true
}
