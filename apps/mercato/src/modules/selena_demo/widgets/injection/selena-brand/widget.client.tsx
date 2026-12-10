"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useSelenaBranding } from '../../../components/useSelenaBranding'

export default function SelenaBrandWidget() {
  const t = useT()
  const selena = useSelenaBranding()
  if (!selena) return null
  return (
    <a
      href="/backend/selena-demo/inbox"
      className="mx-3 flex flex-col gap-0.5 rounded-sm bg-primary px-3 py-2.5 text-primary-foreground transition-opacity hover:opacity-90"
      data-testid="selena-brand-block"
    >
      <span className="text-lg font-bold italic uppercase leading-none tracking-wide">
        {t('selena_demo.brand.wordmark', 'Selena')}
      </span>
      <span className="text-xs font-semibold opacity-80">
        {t('selena_demo.brand.tagline', 'Warranty claims · AI demo')}
      </span>
    </a>
  )
}
