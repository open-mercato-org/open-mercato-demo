import type { z } from 'zod'
import type { Resolver } from './runtime'

export type SubscriberContext = Resolver & {
  container?: Resolver
  tenantId?: string | null
  organizationId?: string | null
}

export function resolveSubscriberContainer(ctx: SubscriberContext): Resolver {
  return ctx.container ?? { resolve: ctx.resolve }
}

function readScopeValue(value: unknown): string | null {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null
}

export type ScopedPayloadResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: 'invalid_payload' | 'scope_mismatch'; issues?: string[] }

export function parseScopedPayload<T extends { tenantId: string; organizationId: string }>(
  schema: z.ZodType<T>,
  payload: unknown,
  ctx: Pick<SubscriberContext, 'tenantId' | 'organizationId'>,
): ScopedPayloadResult<T> {
  const record = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload as Record<string, unknown>) : {}
  const trustedTenant = readScopeValue(ctx.tenantId)
  const trustedOrganization = readScopeValue(ctx.organizationId)
  const payloadTenant = readScopeValue(record.tenantId)
  const payloadOrganization = readScopeValue(record.organizationId)
  if (trustedTenant && payloadTenant && trustedTenant !== payloadTenant) return { ok: false, reason: 'scope_mismatch' }
  if (trustedOrganization && payloadOrganization && trustedOrganization !== payloadOrganization) {
    return { ok: false, reason: 'scope_mismatch' }
  }
  const parsed = schema.safeParse({
    ...record,
    tenantId: trustedTenant ?? payloadTenant,
    organizationId: trustedOrganization ?? payloadOrganization,
  })
  if (!parsed.success) {
    return { ok: false, reason: 'invalid_payload', issues: parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`) }
  }
  return { ok: true, value: parsed.data }
}
