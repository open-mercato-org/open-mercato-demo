import { computeFollowUpDueAt, countUnanswered, planProspectSweep, type SweepTouch } from '../lib/sweep'

const DAY = 86_400_000
const START = new Date('2026-11-01T09:00:00.000Z')

function at(days: number): Date {
  return new Date(START.getTime() + days * DAY)
}

function message(id: string, day: number, outcome: SweepTouch['outcome'] = 'pending', action: SweepTouch['action'] = 'message'): SweepTouch {
  const occurredAt = at(day)
  return { id, action, outcome, occurredAt, followUpDueAt: computeFollowUpDueAt(action, occurredAt) }
}

describe('follow-up sweep', () => {
  it('sets the follow-up due date 10 days after a message, none for a connection request', () => {
    expect(computeFollowUpDueAt('message', START)?.toISOString()).toBe(at(10).toISOString())
    expect(computeFollowUpDueAt('follow_up', START)?.toISOString()).toBe(at(10).toISOString())
    expect(computeFollowUpDueAt('connection_request', START)).toBeNull()
  })

  it('does nothing before 10 days and marks follow-up due at 10 days', () => {
    const touches = [message('m1', 0)]
    expect(planProspectSweep({ touches, now: at(9.9), currentState: 'active', lastHeldAt: null })).toEqual({
      markNoReply: [],
      followUpDue: false,
      onHold: false,
      unansweredCount: 0,
    })
    expect(planProspectSweep({ touches, now: at(10), currentState: 'active', lastHeldAt: null })).toEqual({
      markNoReply: ['m1'],
      followUpDue: true,
      onHold: false,
      unansweredCount: 1,
    })
  })

  it('puts the prospect on hold after three unanswered messages', () => {
    const touches = [message('m1', 0, 'no_reply'), message('f1', 10, 'no_reply', 'follow_up'), message('f2', 20)]
    const plan = planProspectSweep({ touches, now: at(30), currentState: 'follow_up_due', lastHeldAt: null })
    expect(plan).toMatchObject({ markNoReply: ['f2'], onHold: true, followUpDue: false, unansweredCount: 3 })
  })

  it('resets the counter after a reply', () => {
    const touches = [
      message('m1', 0, 'no_reply'),
      message('m2', 10, 'replied'),
      message('m3', 20, 'no_reply'),
      message('m4', 30),
    ]
    const plan = planProspectSweep({ touches, now: at(40), currentState: 'active', lastHeldAt: null })
    expect(plan.unansweredCount).toBe(2)
    expect(plan.onHold).toBe(false)
    expect(plan.followUpDue).toBe(true)
  })

  it('restarts the count after a resumed hold', () => {
    const touches = [message('m1', 0, 'no_reply'), message('m2', 10, 'no_reply'), message('m3', 20, 'no_reply'), message('m4', 35)]
    const plan = planProspectSweep({ touches, now: at(45), currentState: 'active', lastHeldAt: at(31) })
    expect(plan.unansweredCount).toBe(1)
    expect(plan.onHold).toBe(false)
    expect(countUnanswered(touches, null)).toBe(3)
  })

  it('does not mark follow-up due again for messages sent before a resumed hold', () => {
    const touches = [message('m1', 0, 'no_reply'), message('f1', 11, 'no_reply', 'follow_up'), message('f2', 22, 'no_reply', 'follow_up')]
    const plan = planProspectSweep({ touches, now: at(45), currentState: 'active', lastHeldAt: at(33) })
    expect(plan).toEqual({ markNoReply: [], followUpDue: false, onHold: false, unansweredCount: 0 })
  })

  it('never sweeps a pending connection request', () => {
    const touches: SweepTouch[] = [{ id: 'c1', action: 'connection_request', outcome: 'pending', occurredAt: at(0), followUpDueAt: null }]
    expect(planProspectSweep({ touches, now: at(60), currentState: 'awaiting_connection', lastHeldAt: null })).toEqual({
      markNoReply: [],
      followUpDue: false,
      onHold: false,
      unansweredCount: 0,
    })
  })

  it('leaves converted prospects alone', () => {
    const touches = [message('m1', 0)]
    expect(planProspectSweep({ touches, now: at(30), currentState: 'converted', lastHeldAt: null }).markNoReply).toEqual([])
  })
})
