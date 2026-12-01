import { detachDeletedPerson, type CrmDeletedContext } from '../lib/crmDeleted'

export const metadata = {
  event: 'customers.person.deleted',
  persistent: true,
  id: 'prospects:person-deleted',
}

export default async function handle(payload: unknown, ctx: CrmDeletedContext): Promise<void> {
  await detachDeletedPerson(payload, ctx)
}
