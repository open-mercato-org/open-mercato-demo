"use client"

import * as React from 'react'
import { Alert, AlertDescription, AlertTitle } from '@open-mercato/ui/primitives/alert'
import { useT } from '@open-mercato/shared/lib/i18n/context'

export function SelenaWrongTenantAlert() {
  const t = useT()
  return (
    <Alert status="warning" data-testid="selena-wrong-tenant">
      <AlertTitle>{t('selena_demo.wrongTenant.title', 'Wrong account for this demo')}</AlertTitle>
      <AlertDescription>
        {t('selena_demo.wrongTenant.body', 'The Selena demo data lives in the "Selena Demo" tenant. Sign out and sign in as admin@demo.selena.test (or the advisor / quality manager demo user).')}
      </AlertDescription>
    </Alert>
  )
}
