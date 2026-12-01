import { removeDeletedCompany, type CrmDeletedContext } from '../lib/crmDeleted'

export const metadata = {
  event: 'customers.company.deleted',
  persistent: true,
  id: 'prospects:company-deleted',
}

export default async function handle(payload: unknown, ctx: CrmDeletedContext): Promise<void> {
  await removeDeletedCompany(payload, ctx)
}
