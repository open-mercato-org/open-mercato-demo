"use client"

import * as React from 'react'
import Image from 'next/image'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useSelenaBranding } from '../../../components/useSelenaBranding'
import selenaLogo from '../../../components/brand/selena-logo.png'

export default function SelenaBrandWidget() {
  const t = useT()
  const selena = useSelenaBranding()
  if (!selena) return null
  return (
    <a
      href="/backend/selena-demo/inbox"
      className="mx-3 mt-3 flex flex-col gap-2 transition-opacity hover:opacity-90"
      data-testid="selena-brand-block"
      aria-label={t('selena_demo.brand.home', 'Selena warranty claims demo')}
    >
      <Image src={selenaLogo} alt={t('selena_demo.brand.wordmark', 'Selena')} className="h-9 w-auto self-start" priority />
      <span
        className="relative overflow-hidden bg-primary px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-primary-foreground"
        data-selena-chamfer="lg"
      >
        {t('selena_demo.brand.tagline', 'Warranty claims · AI demo')}
        <span aria-hidden className="absolute -bottom-1 right-3 h-3 w-8" data-selena-chamfer="accent" />
      </span>
    </a>
  )
}
