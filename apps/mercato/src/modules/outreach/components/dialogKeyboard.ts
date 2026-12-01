import type * as React from 'react'

export function submitFormOnModEnter(event: React.KeyboardEvent<HTMLElement>): void {
  if (!(event.metaKey || event.ctrlKey) || event.key !== 'Enter') return
  const form = event.currentTarget.querySelector('form')
  if (!form) return
  event.preventDefault()
  form.requestSubmit()
}
