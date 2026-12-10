"use client"

import * as React from 'react'
import { SELENA_FONT_STYLESHEET, SELENA_THEME_ATTRIBUTE, selenaThemeTokens } from '../../../lib/brandTheme'
import { useSelenaBranding } from '../../../components/useSelenaBranding'

const FONT_LINK_ID = 'selena-demo-brand-font'

function applyTokens(root: HTMLElement, tokens: Record<string, string>, previous: readonly string[]): string[] {
  for (const name of previous) {
    if (!(name in tokens)) root.style.removeProperty(name)
  }
  for (const [name, value] of Object.entries(tokens)) root.style.setProperty(name, value)
  return Object.keys(tokens)
}

function ensureFontLink() {
  if (document.getElementById(FONT_LINK_ID)) return
  const link = document.createElement('link')
  link.id = FONT_LINK_ID
  link.rel = 'stylesheet'
  link.href = SELENA_FONT_STYLESHEET
  document.head.appendChild(link)
}

export default function SelenaThemeWidget() {
  const selena = useSelenaBranding()

  React.useEffect(() => {
    if (!selena) return
    const root = document.documentElement
    let applied: string[] = []
    const sync = () => {
      applied = applyTokens(root, selenaThemeTokens(root.classList.contains('dark')), applied)
    }
    ensureFontLink()
    root.setAttribute(SELENA_THEME_ATTRIBUTE, 'on')
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => {
      observer.disconnect()
      for (const name of applied) root.style.removeProperty(name)
      root.removeAttribute(SELENA_THEME_ATTRIBUTE)
      document.getElementById(FONT_LINK_ID)?.remove()
    }
  }, [selena])

  return null
}
