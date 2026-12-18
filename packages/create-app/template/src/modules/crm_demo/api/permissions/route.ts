import { NextResponse } from 'next/server'
import { z } from 'zod'
import type { OpenApiRouteDoc } from '@open-mercato/shared/lib/openapi'
import { runCrmDemoRoute, crmDemoErrorSchema, readJsonBody, notFound } from '../../lib/route'
import { loadOrCreateSettings } from '../../lib/settings'
import {
  PERMISSION_GROUPS,
  TARGET_COUNT,
  applyPermissionOverrides,
  countPermissions,
  type PermissionUser,
} from '../../lib/permissionsModel'

export const metadata = {
  GET: { requireAuth: true, requireFeatures: ['crm_demo.view'] },
  PUT: { requireAuth: true, requireFeatures: ['crm_demo.manage'] },
}

const updateSchema = z.object({
  userId: z.string().min(1).max(100),
  rights: z.array(z.union([z.literal(0), z.literal(1), z.literal(2)])).length(TARGET_COUNT),
})

function payload(users: PermissionUser[]) {
  return {
    groups: PERMISSION_GROUPS,
    users: users.map((user) => ({ ...user, count: countPermissions(user.rights) })),
  }
}

export async function GET(req: Request) {
  return runCrmDemoRoute(req, 'permissions_failed', async ({ context }) => {
    const settings = await loadOrCreateSettings(context.em, context.scope)
    return NextResponse.json(payload(applyPermissionOverrides(settings.permissions)))
  })
}

export async function PUT(req: Request) {
  return runCrmDemoRoute(req, 'permissions_update_failed', async ({ req: request, context, translate }) => {
    const input = await readJsonBody(request, updateSchema, translate)
    const settings = await loadOrCreateSettings(context.em, context.scope)
    const users = applyPermissionOverrides(settings.permissions)
    if (!users.some((user) => user.id === input.userId)) notFound(translate)
    settings.permissions = { ...(settings.permissions ?? {}), [input.userId]: input.rights }
    await context.em.flush()
    return NextResponse.json(payload(applyPermissionOverrides(settings.permissions)))
  })
}

export const openApi: OpenApiRouteDoc = {
  tag: 'CRM Demo',
  summary: 'Demo cell-level permissions',
  methods: {
    GET: { summary: 'Demo users with their view/edit matrix', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 401, description: 'Unauthorized', schema: crmDemoErrorSchema }] },
    PUT: { summary: 'Save one user’s view/edit matrix', responses: [{ status: 200, description: 'OK' }], errors: [{ status: 400, description: 'Invalid input', schema: crmDemoErrorSchema }, { status: 404, description: 'Unknown user', schema: crmDemoErrorSchema }] },
  },
}
