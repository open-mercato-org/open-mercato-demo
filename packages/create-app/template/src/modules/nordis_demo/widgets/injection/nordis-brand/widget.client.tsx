"use client"

import * as React from 'react'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { useSidebarCollapse } from '@open-mercato/ui/backend/AppShell'
import { useNordisBranding } from '../../../components/useNordisBranding'

export default function NordisBrandWidget() {
  const t = useT()
  const nordis = useNordisBranding()
  const { collapsed } = useSidebarCollapse()
  if (!nordis) return null
  const tagline = t('nordis_demo.brand.tagline', 'Warranty claims · AI demo')
  if (collapsed) {
    return (
      <a
        href="/backend/nordis-demo/inbox"
        className="relative mx-auto flex size-10 items-center justify-center overflow-hidden bg-primary text-xs font-semibold uppercase text-primary-foreground transition-opacity hover:opacity-90"
        data-nordis-chamfer="sm"
        data-testid="nordis-brand-block"
        title={tagline}
        aria-label={t('nordis_demo.brand.home', 'Nordis warranty claims demo')}
      >
        {t('nordis_demo.brand.compact', 'AI')}
      </a>
    )
  }
  return (
    <a
      href="/backend/nordis-demo/inbox"
      className="relative mx-3 -mt-4 block w-fit overflow-hidden bg-primary px-3 py-1.5 text-xs font-semibold uppercase tracking-wide text-primary-foreground transition-opacity hover:opacity-90"
      data-nordis-chamfer="lg"
      data-testid="nordis-brand-block"
      aria-label={t('nordis_demo.brand.home', 'Nordis warranty claims demo')}
    >
      {tagline}
      <span aria-hidden className="absolute -bottom-1 right-3 h-3 w-8" data-nordis-chamfer="accent" />
    </a>
  )
}
