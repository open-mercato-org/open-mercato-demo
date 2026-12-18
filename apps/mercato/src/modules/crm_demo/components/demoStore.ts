"use client"

import * as React from 'react'
import { apiCall } from '@open-mercato/ui/backend/utils/apiCall'
import type { DemoState, OrderSummary } from '../lib/types'

type Listener = () => void

let current: DemoState | null = null
const listeners = new Set<Listener>()
let inflight: Promise<DemoState | null> | null = null

function emit() {
  for (const listener of listeners) listener()
}

export function getDemoState(): DemoState | null {
  return current
}

export function setDemoState(next: DemoState | null) {
  current = next
  emit()
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('crm-demo:state', { detail: next }))
}

export function subscribeDemoState(listener: Listener): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

async function request(path: string, init?: RequestInit): Promise<DemoState | null> {
  const call = await apiCall<DemoState>(path, init)
  if (!call.ok || !call.result) return null
  return call.result
}

export async function refreshDemoState(): Promise<DemoState | null> {
  if (inflight) return inflight
  inflight = request('/api/crm_demo/state')
    .then((state) => {
      if (state) setDemoState(state)
      return state
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

export async function runDemoAction(path: string, body?: unknown, method: 'POST' | 'PUT' = 'POST'): Promise<DemoState | null> {
  const state = await request(path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (state && Array.isArray((state as DemoState).orders)) setDemoState(state)
  else await refreshDemoState()
  return getDemoState()
}

export function requestBoardRefresh() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent('crm-demo:board-refresh'))
  window.dispatchEvent(new CustomEvent('om:event', { detail: { id: 'customers.deal.updated', payload: { source: 'crm_demo' } } }))
}

export function useDemoState(): DemoState | null {
  return React.useSyncExternalStore(subscribeDemoState, getDemoState, () => null)
}

export function useOrderForDeal(dealId: string | null | undefined): OrderSummary | null {
  const state = useDemoState()
  return React.useMemo(() => {
    if (!state || !dealId) return null
    return state.orders.find((order) => order.dealId === dealId) ?? null
  }, [state, dealId])
}

export function openDemoDialog(kind: 'request' | 'draft' | 'sent' | 'reply', orderId: string) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('crm-demo:open', { detail: { kind, orderId } }))
}

export function toggleAskAi(open?: boolean) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('crm-demo:ask-ai', { detail: { open } }))
}
