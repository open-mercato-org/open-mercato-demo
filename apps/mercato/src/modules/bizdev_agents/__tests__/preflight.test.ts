import { formatPreflight, redactSecrets, runPreflight, type PreflightDeps } from '../lib/preflight'

function deps(overrides: Partial<PreflightDeps> = {}): PreflightDeps {
  return {
    checkLlm: async () => ({ ok: true, detail: 'provider openai, model gpt-4o-mini' }),
    checkWebResearch: async () => ({ ok: true, detail: 'adapters: tavily', denyLinkedIn: true }),
    liveSearch: async () => ({ ok: true, detail: '3 result(s)', firstUrl: 'https://example.com/a' }),
    liveFetch: async (url) => ({ ok: true, detail: `fetched ${new URL(url).hostname}` }),
    checkPrincipals: async () => [{ agentId: 'bizdev_agents.company_scout', ok: true, detail: '11 features, none forbidden' }],
    checkWorkers: async () => ({ ok: true, detail: 'AUTO_SPAWN_WORKERS=true' }),
    checkSeeds: async () => ({ ok: true, detail: '1 published strategy, 3 Live hook(s)' }),
    checkProcesses: async () => ({ ok: true, detail: 'processes seeded; commands enabled' }),
    ...overrides,
  }
}

describe('demo preflight', () => {
  it('prints ✓ for every passing check', async () => {
    const checks = await runPreflight(deps())
    expect(checks.every((check) => check.ok)).toBe(true)
    const output = formatPreflight(checks)
    expect(output).toContain('✓ LLM provider and model configured')
    expect(output).toContain('✓ One live web fetch — fetched example.com')
    expect(output).toContain('All checks passed.')
  })

  it('reports failures (including thrown errors) with ✗ and keeps going', async () => {
    const checks = await runPreflight(
      deps({
        checkLlm: async () => {
          throw new Error('No LLM provider is configured')
        },
        checkWebResearch: async () => ({ ok: true, detail: 'adapters: tavily', denyLinkedIn: false }),
        liveSearch: async () => ({ ok: false, detail: 'rate_limited', firstUrl: null }),
      }),
    )
    const output = formatPreflight(checks)
    expect(output).toContain('✗ LLM provider and model configured — No LLM provider is configured')
    expect(output).toContain('✗ web_fetch denylist blocks linkedin.com')
    expect(output).toContain('✗ One live web search — rate_limited')
    expect(output).toContain('3 check(s) failed.')
    expect(checks.find((check) => check.key === 'live_fetch')?.ok).toBe(true)
  })

  it('never prints key values', async () => {
    const key = 'tvly-abcdef1234567890'
    const checks = await runPreflight(deps({ checkWebResearch: async () => ({ ok: false, detail: `invalid key ${key}`, denyLinkedIn: true }) }))
    expect(formatPreflight(checks)).not.toContain(key)
    expect(redactSecrets('sk-live_1234567890abcdef')).toBe('[redacted]')
  })
})
