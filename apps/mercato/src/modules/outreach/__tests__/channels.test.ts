import { allowedChannelsForNextAction, channelForNextAction, checkChannelText, countCharacters, touchDefaultsForDraft } from '../lib/channels'

describe('channel limits', () => {
  it('accepts a 299-character connection note and refuses 300', () => {
    expect(checkChannelText('linkedin_connection_note', 'a'.repeat(299), null)).toEqual([])
    expect(checkChannelText('linkedin_connection_note', 'a'.repeat(300), null)).toEqual([
      { field: 'body', reason: 'too_long', count: 300, limit: 299 },
    ])
  })

  it('refuses an email subject of 121 characters and requires a subject', () => {
    expect(checkChannelText('email', 'Hello', 's'.repeat(120))).toEqual([])
    expect(checkChannelText('email', 'Hello', 's'.repeat(121))).toEqual([
      { field: 'subject', reason: 'too_long', count: 121, limit: 120 },
    ])
    expect(checkChannelText('email', 'Hello', null)[0]).toMatchObject({ field: 'subject', reason: 'required' })
  })

  it('refuses a subject on non-email channels and an empty body', () => {
    expect(checkChannelText('linkedin_dm', 'Hi', 'Subject')[0]).toMatchObject({ field: 'subject', reason: 'not_allowed' })
    expect(checkChannelText('intro_request', '', null)[0]).toMatchObject({ field: 'body', reason: 'required' })
  })

  it('applies the DM, email and intro limits', () => {
    expect(checkChannelText('linkedin_dm', 'a'.repeat(1001), null)[0]).toMatchObject({ limit: 1000 })
    expect(checkChannelText('email', 'a'.repeat(1501), 'Subject')[0]).toMatchObject({ limit: 1500 })
    expect(checkChannelText('intro_request', 'a'.repeat(601), null)[0]).toMatchObject({ limit: 600 })
  })

  it('counts characters by code point', () => {
    expect(countCharacters('👋'.repeat(299))).toBe(299)
    expect(checkChannelText('linkedin_connection_note', '👋'.repeat(299), null)).toEqual([])
  })

  it('maps next actions to channels', () => {
    expect(channelForNextAction('connect')).toBe('linkedin_connection_note')
    expect(channelForNextAction('dm')).toBe('linkedin_dm')
    expect(channelForNextAction('ask_for_call')).toBe('linkedin_dm')
    expect(allowedChannelsForNextAction('ask_for_call')).toEqual(['linkedin_dm', 'email'])
    expect(channelForNextAction('ask_for_intro')).toBe('intro_request')
    expect(channelForNextAction('none')).toBeNull()
  })

  it('prefills the touch for a connection note as a connection request', () => {
    expect(touchDefaultsForDraft('linkedin_connection_note')).toEqual({ channel: 'linkedin', action: 'connection_request' })
    expect(touchDefaultsForDraft('email')).toEqual({ channel: 'email', action: 'message' })
  })
})
