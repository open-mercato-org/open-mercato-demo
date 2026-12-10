import { buildRunRows } from '../backend/agents/[id]/components/workspaceShared'

describe('buildRunRows', () => {
  it('marks a finished run without a proposal as completed, not pending', () => {
    const [row] = buildRunRows(
      [{ id: 'run-1', status: 'ok', result_kind: 'research', created_at: '2026-12-10T10:00:00.000Z', latency_ms: 2300, input_tokens: 100, output_tokens: 20 }],
      [],
    )
    expect(row.outcome).toBe('completed')
    expect(row.durationMs).toBe(2300)
    expect(row.tokens).toBe(120)
  })

  it('keeps a still-running run without a proposal pending', () => {
    const [row] = buildRunRows([{ id: 'run-2', status: 'running', created_at: '2026-12-10T10:00:00.000Z' }], [])
    expect(row.outcome).toBe('pending')
    expect(row.tokens).toBeNull()
  })

  it('still derives the outcome of a proposal from its disposition', () => {
    const [row] = buildRunRows(
      [{ id: 'run-3', status: 'ok', created_at: '2026-12-10T10:00:00.000Z' }],
      [{ id: 'p-1', run_id: 'run-3', disposition: 'pending', payload: {} }],
    )
    expect(row.outcome).toBe('pending')
  })
})
