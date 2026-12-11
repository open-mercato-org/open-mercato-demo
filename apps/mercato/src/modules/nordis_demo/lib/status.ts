import type { EntityManager } from '@mikro-orm/postgresql'
import type { AwilixContainer } from 'awilix'
import { llmProviderRegistry } from '@open-mercato/shared/lib/ai/llm-provider-registry'
import {
  readEnabledWorkflowCommandIds,
  resolveWorkflowCommandConfigService,
} from '@open-mercato/core/modules/workflows/lib/workflow-command-settings'
import { NORDIS_WORKFLOW_SAFE_COMMAND_IDS } from './constants'
import { queryCount, queryRows } from './db'

const STATUS_COUNTS: ReadonlyArray<{ label: string; table: string }> = [
  { label: 'organizations', table: 'organizations' },
  { label: 'users', table: 'users' },
  { label: 'products', table: 'catalog_products' },
  { label: 'productVariants', table: 'catalog_product_variants' },
  { label: 'attachments', table: 'attachments' },
  { label: 'customers', table: 'customer_entities' },
  { label: 'customerAddresses', table: 'customer_addresses' },
  { label: 'warehouses', table: 'wms_warehouses' },
  { label: 'lots', table: 'wms_inventory_lots' },
  { label: 'balances', table: 'wms_inventory_balances' },
  { label: 'orders', table: 'sales_orders' },
  { label: 'invoices', table: 'sales_invoices' },
  { label: 'invoiceLines', table: 'sales_invoice_lines' },
  { label: 'claims', table: 'warranty_claims' },
  { label: 'claimLines', table: 'warranty_claim_lines' },
]

const AI_PROVIDER_ENV_KEYS = [
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'AZURE_OPENAI_API_KEY',
  'AZURE_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'MISTRAL_API_KEY',
] as const

export type NordisStatus = {
  counts: Record<string, number>
  workflowCommands: { commandId: string; enabled: boolean }[]
  aiProvider: { configured: boolean; providers: string[] }
}

export function resolveAiProviderStatus(env: Record<string, string | undefined> = process.env): NordisStatus['aiProvider'] {
  const registered = llmProviderRegistry.listConfigured(env).map((provider) => provider.id)
  if (registered.length > 0) return { configured: true, providers: registered }
  const fromEnv = AI_PROVIDER_ENV_KEYS.filter((key) => Boolean(env[key]?.trim()))
  return { configured: fromEnv.length > 0, providers: fromEnv.map((key) => `env:${key}`) }
}

export async function collectNordisStatus(em: EntityManager, container: AwilixContainer, tenantId: string): Promise<NordisStatus> {
  const softDeleteRows = await queryRows<{ table_name: string }>(
    em,
    `select table_name from information_schema.columns where table_schema = current_schema() and column_name = 'deleted_at'`,
  )
  const softDeleteTables = new Set(softDeleteRows.map((row) => row.table_name))
  const counts: Record<string, number> = {}
  for (const entry of STATUS_COUNTS) {
    const deletedClause = softDeleteTables.has(entry.table) ? ' and deleted_at is null' : ''
    counts[entry.label] = await queryCount(em, `select count(*) as count from "${entry.table}" where tenant_id = ?${deletedClause}`, [tenantId])
  }
  const service = resolveWorkflowCommandConfigService(container)
  const enabledIds = new Set((await readEnabledWorkflowCommandIds(service, tenantId)) ?? [])
  return {
    counts,
    workflowCommands: NORDIS_WORKFLOW_SAFE_COMMAND_IDS.map((commandId) => ({ commandId, enabled: enabledIds.has(commandId) })),
    aiProvider: resolveAiProviderStatus(),
  }
}
