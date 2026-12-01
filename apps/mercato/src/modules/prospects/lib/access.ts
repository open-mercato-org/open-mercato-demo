type RbacLike = {
  userHasAllFeatures: (
    userId: string,
    features: string[],
    scope: { tenantId: string | null; organizationId: string | null },
  ) => Promise<boolean>
}

type Resolver = { resolve: <T = unknown>(name: string) => T }

export async function userHasFeatures(
  container: Resolver,
  userId: string | null,
  features: readonly string[],
  scope: { tenantId: string; organizationId: string },
): Promise<boolean> {
  if (!userId) return false
  let rbac: RbacLike | null = null
  try {
    rbac = container.resolve<RbacLike>('rbacService')
  } catch {
    return false
  }
  if (!rbac || typeof rbac.userHasAllFeatures !== 'function') return false
  return rbac.userHasAllFeatures(userId, [...features], scope)
}
