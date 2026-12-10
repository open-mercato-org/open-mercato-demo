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
      className="relative mx-3 overflow-hidden bg-primary px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-primary-foreground transition-opacity hover:opacity-90"
      data-selena-chamfer="lg"
      data-testid="selena-brand-block"
      aria-label={t('selena_demo.brand.home', 'Selena warranty claims demo')}
    >
      {t('selena_demo.brand.tagline', 'Warranty claims · AI demo')}
      <span aria-hidden className="absolute -bottom-1 right-3 h-3 w-8" data-selena-chamfer="accent" />
    </a>
  )
}
