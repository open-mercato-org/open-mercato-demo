"use client"

import * as React from 'react'
import { apiCallOrThrow } from '@open-mercato/ui/backend/utils/apiCall'
import { Button } from '@open-mercato/ui/primitives/button'
import { Input } from '@open-mercato/ui/primitives/input'
import { Textarea } from '@open-mercato/ui/primitives/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@open-mercato/ui/primitives/select'
import { useT } from '@open-mercato/shared/lib/i18n/context'
import { HOOK_CHANNELS, matchContextBaseSchema, type HookChannel } from '../data/validators'
import type { HookMatch, LeafTrace } from '../lib/hookMatcher'
import { useStrategyOptions } from './useStrategyOptions'

const GLOBAL_VALUE = '__global__'

export const SAMPLE_MATCH_CONTEXT = {
  company: { industry: 'freight forwarding', headcount: 640, country: 'DE', isCustomer: false },
  facts: {
    'trigger:new_coo': { value: 'New COO appointed', observedAt: '2026-10-01', ageDays: 60 },
  },
  triggers: [{ key: 'trigger:new_coo', ageDays: 60 }],
  person: { seat: 'COO', seniority: 'c_level', warmthLevel: 'acquaintance' },
}

type MatchResponse = HookMatch & { strategyId: string | null; source: 'prospect' | 'inline' }

function formatValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string') return value
  return JSON.stringify(value)
}

function TraceTable({ trace, testId }: { trace: LeafTrace[]; testId: string }) {
  const t = useT()
  if (!trace.length) return <p className="text-xs text-muted-foreground">{t('bizdev_playbooks.match.noLeaves', 'No rules evaluated.')}</p>
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs" data-testid={testId}>
        <thead>
          <tr className="border-b border-border text-left text-muted-foreground">
            <th className="py-1 pr-2 font-medium">{t('bizdev_playbooks.match.columns.field', 'Field')}</th>
            <th className="py-1 pr-2 font-medium">{t('bizdev_playbooks.match.columns.operator', 'Operator')}</th>
            <th className="py-1 pr-2 font-medium">{t('bizdev_playbooks.match.columns.expected', 'Expected')}</th>
            <th className="py-1 pr-2 font-medium">{t('bizdev_playbooks.match.columns.actual', 'Actual')}</th>
            <th className="py-1 font-medium">{t('bizdev_playbooks.match.columns.result', 'Result')}</th>
          </tr>
        </thead>
        <tbody>
          {trace.map((leaf, index) => (
            <tr key={`${leaf.field}-${index}`} className="border-b border-border align-top">
              <td className="py-1 pr-2 font-mono">{leaf.field}</td>
              <td className="py-1 pr-2">{leaf.operator}</td>
              <td className="py-1 pr-2">{formatValue(leaf.expected)}</td>
              <td className="py-1 pr-2">{formatValue(leaf.actual)}</td>
              <td className={leaf.passed ? 'py-1 text-status-success-text' : 'py-1 text-status-error-text'}>
                {leaf.passed ? t('bizdev_playbooks.match.passed', 'pass') : t('bizdev_playbooks.match.failed', 'fail')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function TestMatchPanel({ focusHookId, defaultStrategyId }: { focusHookId?: string; defaultStrategyId?: string | null }) {
  const t = useT()
  const { options } = useStrategyOptions()
  const [strategyId, setStrategyId] = React.useState<string>(defaultStrategyId || GLOBAL_VALUE)
  const [channel, setChannel] = React.useState<HookChannel>('linkedin_dm')
  const [prospectId, setProspectId] = React.useState('')
  const [contextText, setContextText] = React.useState(() => JSON.stringify(SAMPLE_MATCH_CONTEXT, null, 2))
  const [running, setRunning] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const [result, setResult] = React.useState<MatchResponse | null>(null)

  const run = async () => {
    setError(null)
    setResult(null)
    const body: Record<string, unknown> = { channel, strategyId: strategyId === GLOBAL_VALUE ? null : strategyId }
    if (prospectId.trim()) {
      body.prospectId = prospectId.trim()
    } else {
      try {
        const parsed = matchContextBaseSchema.safeParse(JSON.parse(contextText))
        if (!parsed.success) {
          setError(t('bizdev_playbooks.match.invalidContext', 'The context does not match the expected shape.'))
          return
        }
        body.context = parsed.data
      } catch {
        setError(t('bizdev_playbooks.hooks.condition.invalidJson', 'Invalid JSON.'))
        return
      }
    }
    setRunning(true)
    try {
      const call = await apiCallOrThrow<MatchResponse>('/api/bizdev_playbooks/hooks/match', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }, { errorMessage: t('bizdev_playbooks.match.error', 'Matching failed') })
      setResult(call.result ?? null)
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : t('bizdev_playbooks.match.error', 'Matching failed'))
    } finally {
      setRunning(false)
    }
  }

  const focusRejection = focusHookId ? result?.rejected.find((entry) => entry.hookId === focusHookId) ?? null : null

  return (
    <div className="space-y-3 text-sm" data-testid="bizdev-test-match">
      <p className="text-muted-foreground">
        {t('bizdev_playbooks.match.help', 'Runs the matcher against Live hooks. Nothing is saved.')}
      </p>
      <div className="grid grid-cols-1 gap-2">
        <Select value={strategyId} onValueChange={setStrategyId}>
          <SelectTrigger aria-label={t('bizdev_playbooks.hooks.fields.strategy', 'Strategy')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={GLOBAL_VALUE}>{t('bizdev_playbooks.match.globalOnly', 'Global hooks only')}</SelectItem>
            {options.map((option) => (
              <SelectItem key={option.value} value={option.value}>{option.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={channel} onValueChange={(value) => setChannel(value as HookChannel)}>
          <SelectTrigger aria-label={t('bizdev_playbooks.match.channel', 'Channel')}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {HOOK_CHANNELS.map((entry) => (
              <SelectItem key={entry} value={entry}>{t(`bizdev_playbooks.channels.${entry}`, entry)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          value={prospectId}
          placeholder={t('bizdev_playbooks.match.prospectId', 'Prospect id (optional)')}
          aria-label={t('bizdev_playbooks.match.prospectId', 'Prospect id (optional)')}
          onChange={(event) => setProspectId(event.target.value)}
        />
        {!prospectId.trim() ? (
          <Textarea
            value={contextText}
            rows={10}
            className="font-mono text-xs"
            aria-label={t('bizdev_playbooks.match.context', 'Prospect context')}
            onChange={(event) => setContextText(event.target.value)}
          />
        ) : null}
      </div>
      <Button type="button" onClick={run} disabled={running} data-testid="bizdev-run-match">
        {running ? t('bizdev_playbooks.match.running', 'Matching…') : t('bizdev_playbooks.match.run', 'Run match')}
      </Button>
      {error ? <p className="text-status-error-text">{error}</p> : null}
      {result ? (
        <div className="space-y-3" data-testid="bizdev-match-result">
          {result.hook ? (
            <>
              <p className="font-medium" data-testid="bizdev-match-winner">
                {t('bizdev_playbooks.match.winner', 'Matched: {title}', { title: result.hook.title })}
              </p>
              <TraceTable trace={result.reason.useWhen} testId="bizdev-match-trace" />
            </>
          ) : (
            <>
              <p className="font-medium" data-testid="bizdev-match-none">{t('bizdev_playbooks.match.none', 'No hook fits')}</p>
              {result.closestRejection ? (
                <>
                  <p className="text-muted-foreground">
                    {t('bizdev_playbooks.match.closest', 'Closest: {title} (failed on {failedOn})', {
                      title: result.closestRejection.title,
                      failedOn: t(`bizdev_playbooks.match.failedOn.${result.closestRejection.failedOn}`, result.closestRejection.failedOn),
                    })}
                  </p>
                  <TraceTable trace={result.closestRejection.trace} testId="bizdev-match-closest-trace" />
                </>
              ) : null}
            </>
          )}
          {focusRejection && focusRejection.hookId !== result.closestRejection?.hookId ? (
            <div className="space-y-1">
              <p className="text-muted-foreground">
                {t('bizdev_playbooks.match.thisHookRejected', 'This hook was rejected on {failedOn}', {
                  failedOn: t(`bizdev_playbooks.match.failedOn.${focusRejection.failedOn}`, focusRejection.failedOn),
                })}
              </p>
              <TraceTable trace={focusRejection.trace} testId="bizdev-match-focus-trace" />
            </div>
          ) : null}
          {result.rejected.length ? (
            <p className="text-xs text-muted-foreground">
              {t('bizdev_playbooks.match.rejectedCount', '{count} hook(s) rejected before the result.', { count: result.rejected.length })}
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
