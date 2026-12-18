import type { TranslateFn } from '@open-mercato/shared/lib/i18n/context'
import { DEFAULT_CURRENCY, PROCESSING_STEPS, type OrderStepKey } from '../lib/constants'
import type { OrderSummary } from '../lib/types'

export function formatMoney(amount: number | null | undefined, currency: string = DEFAULT_CURRENCY): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return ''
  const formatted = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0, useGrouping: true })
    .format(Math.round(amount))
    .replace(/,/g, ' ')
  return `${formatted} ${currency}`
}

export function isProcessingStep(step: string): boolean {
  return PROCESSING_STEPS.includes(step as OrderStepKey)
}

export function relativeAge(t: TranslateFn, order: Pick<OrderSummary, 'receivedLabel' | 'createdAt'>, now: number = Date.now()): string {
  if (order.receivedLabel) return order.receivedLabel
  const created = new Date(order.createdAt).getTime()
  if (!Number.isFinite(created)) return ''
  const minutes = Math.max(0, Math.floor((now - created) / 60000))
  if (minutes < 1) return t('crm_demo.card.age.now', 'now')
  if (minutes < 60) return t('crm_demo.card.age.minutes', '{count} min', { count: minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return t('crm_demo.card.age.hours', '{count} hr', { count: hours })
  return t('crm_demo.card.age.days', '{count} d', { count: Math.floor(hours / 24) })
}

export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('')
}

export function readOrderSummary(value: unknown): OrderSummary | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Partial<OrderSummary>
  if (typeof candidate.id !== 'string' || typeof candidate.companyName !== 'string' || typeof candidate.step !== 'string') return null
  return candidate as OrderSummary
}
