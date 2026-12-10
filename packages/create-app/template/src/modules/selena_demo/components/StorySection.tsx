"use client"

import * as React from 'react'

type StorySectionProps = {
  id?: string
  testId?: string
  step?: number
  icon?: React.ReactNode
  title: string
  description?: string
  aside?: React.ReactNode
  className?: string
  children: React.ReactNode
}

export function StorySection({ id, testId, step, icon, title, description, aside, className, children }: StorySectionProps) {
  return (
    <section id={id} className={`scroll-mt-4 rounded-xl border border-border bg-card p-5 ${className ?? ''}`} data-testid={testId ?? id}>
      <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-2.5">
          {step !== undefined ? (
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground">
              {step}
            </span>
          ) : icon ? (
            <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center text-muted-foreground">{icon}</span>
          ) : null}
          <div className="min-w-0 space-y-0.5">
            <h2 className="text-sm font-semibold leading-6">{title}</h2>
            {description ? <p className="text-xs text-muted-foreground">{description}</p> : null}
          </div>
        </div>
        {aside}
      </header>
      {children}
    </section>
  )
}
