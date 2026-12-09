import { readWorkspaceContext, visibleTimeline } from '../lib/workspaceView'

describe('visibleTimeline', () => {
  it('returns everything without a limit', () => {
    expect(visibleTimeline([1, 2, 3])).toEqual({ visible: [1, 2, 3], hiddenCount: 0 })
  })

  it('keeps the first entries and counts the rest', () => {
    expect(visibleTimeline([1, 2, 3, 4, 5], 3)).toEqual({ visible: [1, 2, 3], hiddenCount: 2 })
  })

  it('does not hide anything when the list fits', () => {
    expect(visibleTimeline([1, 2], 3)).toEqual({ visible: [1, 2], hiddenCount: 0 })
  })
})

describe('readWorkspaceContext', () => {
  it('rejects missing or blank prospect ids', () => {
    expect(readWorkspaceContext(null)).toBeNull()
    expect(readWorkspaceContext({ prospectId: '  ' })).toBeNull()
  })

  it('reads surface and callback', () => {
    const onChanged = jest.fn()
    expect(readWorkspaceContext({ prospectId: 'p-1', surface: 'work-list', onChanged })).toEqual({
      prospectId: 'p-1',
      surface: 'work-list',
      onChanged,
    })
  })

  it('drops unknown surfaces and non-function callbacks', () => {
    expect(readWorkspaceContext({ prospectId: 'p-1', surface: 'elsewhere', onChanged: 'nope' })).toEqual({
      prospectId: 'p-1',
      surface: null,
      onChanged: null,
    })
  })
})
