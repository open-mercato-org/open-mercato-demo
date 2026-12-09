"use client"

import * as React from 'react'

export function AgentPulse({ className = '' }: { className?: string }) {
  return (
    <span className={`relative inline-flex size-2.5 shrink-0 ${className}`} aria-hidden="true">
      <span className="absolute inline-flex size-full animate-ping rounded-full bg-status-info-icon opacity-70" />
      <span className="relative inline-flex size-2.5 rounded-full bg-status-info-icon" />
    </span>
  )
}
