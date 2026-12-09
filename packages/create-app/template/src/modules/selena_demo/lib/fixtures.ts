import pt1 from '../fixtures/claims/PT-1.json'
import pl1 from '../fixtures/claims/PL-1.json'
import ro1 from '../fixtures/claims/RO-1.json'
import pl2 from '../fixtures/claims/PL-2.json'
import pt2 from '../fixtures/claims/PT-2.json'
import weather from '../fixtures/weather.json'
import {
  selenaClaimFixtureSchema,
  selenaWeatherFixtureSchema,
  type SelenaClaimFixture,
  type SelenaFixtureId,
  type SelenaWeatherEntry,
} from '../data/validators'

export const SELENA_CLAIM_FIXTURES: readonly SelenaClaimFixture[] = [pt1, pl1, ro1, pl2, pt2].map((raw) =>
  selenaClaimFixtureSchema.parse(raw),
)

const parsedWeather = selenaWeatherFixtureSchema.parse(weather)

export const SELENA_WEATHER_SOURCE = parsedWeather.source

export const SELENA_WEATHER_ENTRIES: readonly SelenaWeatherEntry[] = parsedWeather.entries

export function getSelenaClaimFixture(id: SelenaFixtureId): SelenaClaimFixture {
  const fixture = SELENA_CLAIM_FIXTURES.find((entry) => entry.id === id)
  if (!fixture) throw new Error(`[internal] Unknown Selena claim fixture ${id}`)
  return fixture
}

function normalizeCity(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase()
}

export function findSelenaWeather(city: string, date: string): SelenaWeatherEntry | null {
  const wanted = normalizeCity(city)
  const day = date.slice(0, 10)
  return SELENA_WEATHER_ENTRIES.find((entry) => normalizeCity(entry.city) === wanted && entry.date === day) ?? null
}

export function buildEmailPreview(body: string, maxLength = 140): string {
  const firstParagraph = body
    .split(/\n\s*\n/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => part.length > 0)
  const candidate = firstParagraph.length > 1 ? firstParagraph[1] : firstParagraph[0] ?? ''
  return candidate.length > maxLength ? `${candidate.slice(0, maxLength - 1).trimEnd()}…` : candidate
}
