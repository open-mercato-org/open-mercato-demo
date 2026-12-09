"use client"

import * as React from 'react'

const DEFAULT_DURATION_MS = 800

export function useAnimatedNumber(target: number, durationMs: number = DEFAULT_DURATION_MS): number {
  const [display, setDisplay] = React.useState(target)
  const current = React.useRef(target)

  React.useEffect(() => {
    const from = current.current
    if (from === target) return
    let frame = 0
    const startedAt = performance.now()
    const step = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / durationMs)
      const eased = 1 - Math.pow(1 - progress, 3)
      const value = from + (target - from) * eased
      current.current = value
      setDisplay(value)
      if (progress < 1) frame = requestAnimationFrame(step)
    }
    frame = requestAnimationFrame(step)
    return () => cancelAnimationFrame(frame)
  }, [target, durationMs])

  return display
}

export function useRecentChange(value: number, holdMs: number): number | null {
  const previous = React.useRef(value)
  const [delta, setDelta] = React.useState<number | null>(null)

  React.useEffect(() => {
    const before = previous.current
    previous.current = value
    if (before === value) return
    setDelta(value - before)
    const timer = setTimeout(() => setDelta(null), holdMs)
    return () => clearTimeout(timer)
  }, [value, holdMs])

  return delta
}

export function useNow(active: boolean, intervalMs: number = 1000): number {
  const [now, setNow] = React.useState(() => Date.now())
  React.useEffect(() => {
    if (!active) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(timer)
  }, [active, intervalMs])
  return now
}
