"use client"

import * as React from 'react'
import { Alert, AlertDescription, AlertTitle } from '@open-mercato/ui/primitives/alert'
import { useT } from '@open-mercato/shared/lib/i18n/context'

export function NordisWrongTenantAlert() {
  const t = useT()
  return (
    <Alert status="warning" data-testid="nordis-wrong-tenant">
      <AlertTitle>{t('nordis_demo.wrongTenant.title', 'Wrong account for this demo')}</AlertTitle>
      <AlertDescription>
        {t('nordis_demo.wrongTenant.body', 'The Nordis demo data lives in the "Nordis Demo" tenant. Sign out and sign in as admin@demo.nordis.test (or the advisor / quality manager demo user).')}
      </AlertDescription>
    </Alert>
  )
}
