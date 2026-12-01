import { expect, test } from '@playwright/test'
import { apiRequest, getAuthToken } from '@open-mercato/core/helpers/integration/api'
import { readJsonSafe } from '@open-mercato/core/helpers/integration/generalFixtures'
import {
  SEATS_API,
  addCompany,
  cleanupFixture,
  createFixture,
  createPublishedStrategy,
  readSeats,
  setSeat,
  setSeatOk,
} from './helpers'

test.describe('TC-BIZDEV-PR-004: ranked seats', () => {
  test('ranks seats 1–3, promotes a backup and refuses a fourth seat', async ({ request }) => {
    const token = await getAuthToken(request, 'admin')
    const fixture = createFixture()
    try {
      const { strategyId } = await createPublishedStrategy(request, token, fixture)
      const company = await addCompany(request, token, fixture, {
        strategyId,
        name: `TC Seats ${fixture.stamp}`,
        domain: `tc-seats-${fixture.stamp}.example`,
      })
      const base = { customerCompanyId: company.customerCompanyId, strategyId }
      const champion = await setSeatOk(request, token, fixture, { ...base, rank: 1, seatTitle: 'COO', firstName: 'Cara', lastName: `Champion${fixture.stamp}` })
      const backup = await setSeatOk(request, token, fixture, {
        ...base,
        rank: 2,
        seatTitle: 'Head of Operations',
        firstName: 'Ben',
        lastName: `Backup${fixture.stamp}`,
        profileUrl: `https://www.linkedin.com/in/ben-backup-${fixture.stamp}`,
      })
      await setSeatOk(request, token, fixture, { ...base, rank: 3, seatTitle: 'CTO', firstName: 'Tia', lastName: `Third${fixture.stamp}` })

      const seats = await readSeats(request, token, company.customerCompanyId, strategyId)
      expect(seats.map((seat) => [seat.rank, seat.role])).toEqual([
        [1, 'champion'],
        [2, 'backup'],
        [3, 'backup'],
      ])

      const sameUrl = await setSeatOk(request, token, fixture, {
        ...base,
        rank: 2,
        seatTitle: 'Head of Operations (updated)',
        firstName: 'Benjamin',
        lastName: 'Different',
        profileUrl: `https://linkedin.com/in/ben-backup-${fixture.stamp}/`,
      })
      expect(sameUrl.customerPersonId).toBe(backup.customerPersonId)

      const fourthRank = await setSeat(request, token, { ...base, rank: 4, seatTitle: 'CFO', firstName: 'Fay', lastName: `Fourth${fixture.stamp}` })
      expect(fourthRank.status()).toBe(400)
      const taken = await setSeat(request, token, { ...base, rank: 3, seatTitle: 'CFO', firstName: 'Fay', lastName: `Fourth${fixture.stamp}` })
      const takenBody = await readJsonSafe<{ code?: string }>(taken)
      expect(taken.status()).toBe(409)
      expect(takenBody?.code).toBe('rank_taken')

      const backupSeat = (await readSeats(request, token, company.customerCompanyId, strategyId)).find((seat) => seat.rank === 2)!
      const promote = await apiRequest(request, 'POST', `${SEATS_API}/${backupSeat.id}/promote`, { token, data: {} })
      expect(promote.status(), await promote.text()).toBe(200)
      const after = await readSeats(request, token, company.customerCompanyId, strategyId)
      expect(after.find((seat) => seat.rank === 1)?.customerPersonId).toBe(backup.customerPersonId)
      expect(after.find((seat) => seat.rank === 2)?.customerPersonId).toBe(champion.customerPersonId)
      expect(after.find((seat) => seat.rank === 1)?.role).toBe('champion')
    } finally {
      await cleanupFixture(request, token, fixture)
    }
  })
})
