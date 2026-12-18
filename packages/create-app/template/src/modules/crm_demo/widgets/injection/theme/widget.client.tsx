"use client"

import * as React from 'react'
import {
  CRM_DEMO_FONT_STYLESHEET,
  CRM_DEMO_THEME_ATTRIBUTE,
  crmDemoThemeCss,
  crmDemoThemeTokens,
} from '../../../lib/theme'

const FONT_LINK_ID = 'crm-demo-theme-font'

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
  link.href = CRM_DEMO_FONT_STYLESHEET
  document.head.appendChild(link)
}

function adoptThemeSheet(): () => void {
  if (typeof CSSStyleSheet === 'undefined' || !('adoptedStyleSheets' in document)) return () => {}
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(crmDemoThemeCss())
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]
  return () => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((entry) => entry !== sheet)
  }
}

export default function CrmDemoThemeWidget() {
  React.useEffect(() => {
    const root = document.documentElement
    let applied: string[] = []
    const sync = () => {
      applied = applyTokens(root, crmDemoThemeTokens(root.classList.contains('dark')), applied)
    }
    ensureFontLink()
    const removeSheet = adoptThemeSheet()
    root.setAttribute(CRM_DEMO_THEME_ATTRIBUTE, 'on')
    sync()
    const observer = new MutationObserver(sync)
    observer.observe(root, { attributes: true, attributeFilter: ['class'] })
    return () => {
      observer.disconnect()
      removeSheet()
      for (const name of applied) root.style.removeProperty(name)
      root.removeAttribute(CRM_DEMO_THEME_ATTRIBUTE)
      document.getElementById(FONT_LINK_ID)?.remove()
    }
  }, [])

  return null
}
