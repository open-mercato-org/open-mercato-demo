import pt1 from '../fixtures/claims/PT-1.json'
import pl1 from '../fixtures/claims/PL-1.json'
import ro1 from '../fixtures/claims/RO-1.json'
import pl2 from '../fixtures/claims/PL-2.json'
import pt2 from '../fixtures/claims/PT-2.json'
import weather from '../fixtures/weather.json'
import {
  nordisClaimFixtureSchema,
  nordisWeatherFixtureSchema,
  type NordisClaimFixture,
  type NordisFixtureId,
  type NordisWeatherEntry,
} from '../data/validators'

export const NORDIS_CLAIM_FIXTURES: readonly NordisClaimFixture[] = [pt1, pl1, ro1, pl2, pt2].map((raw) =>
  nordisClaimFixtureSchema.parse(raw),
)

const parsedWeather = nordisWeatherFixtureSchema.parse(weather)

export const NORDIS_WEATHER_SOURCE = parsedWeather.source

export const NORDIS_WEATHER_ENTRIES: readonly NordisWeatherEntry[] = parsedWeather.entries

export function getNordisClaimFixture(id: NordisFixtureId): NordisClaimFixture {
  const fixture = NORDIS_CLAIM_FIXTURES.find((entry) => entry.id === id)
  if (!fixture) throw new Error(`[internal] Unknown Nordis claim fixture ${id}`)
  return fixture
}

function normalizeCity(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
}

export function findNordisWeather(city: string, date: string): NordisWeatherEntry | null {
  const wanted = normalizeCity(city)
  const day = date.slice(0, 10)
  return NORDIS_WEATHER_ENTRIES.find((entry) => normalizeCity(entry.city) === wanted && entry.date === day) ?? null
}

export function buildEmailPreview(body: string, maxLength = 140): string {
  const firstParagraph = body
    .split(/\n\s*\n/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part.length > 0)
  const candidate = firstParagraph.length > 1 ? firstParagraph[1] : firstParagraph[0] ?? ''
  return candidate.length > maxLength ? `${candidate.slice(0, maxLength - 1).trimEnd()}…` : candidate
}
