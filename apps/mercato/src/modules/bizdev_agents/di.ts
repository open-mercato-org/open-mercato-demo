import { asValue } from 'awilix'
import type { AppContainer } from '@open-mercato/shared/lib/di/container'
import { BIZDEV_WORKFLOW_FUNCTIONS, createWorkflowFunctionDeps } from './lib/workflowFunctions'
import { registerBizdevTestDoubles } from './lib/testDoubles'

export const workflowFunctionKey = (name: string): string => `workflowFunction:${name}`

export function register(container: AppContainer) {
  registerBizdevTestDoubles()
  const deps = createWorkflowFunctionDeps(container)
  const registrations: Record<string, ReturnType<typeof asValue>> = {}
  for (const entry of BIZDEV_WORKFLOW_FUNCTIONS) {
    registrations[workflowFunctionKey(entry.name)] = asValue(entry.factory(deps))
  }
  container.register(registrations)
}
