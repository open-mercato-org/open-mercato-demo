import type { NordisOrgKey, NordisSegment } from '../lib/constants'

export type NordisCustomerSeed = {
  key: string
  displayName: string
  legalName: string
  orgKey: NordisOrgKey
  country: string
  language: string
  segment: NordisSegment
  domain: string
  primaryEmail: string
  primaryPhone: string
  taxId: string
  address: { addressLine1: string; city: string; postalCode: string; region: string | null }
  contact: { firstName: string; lastName: string; jobTitle: string; email: string; phone: string }
  role: string
}

export const NORDIS_CUSTOMERS: readonly NordisCustomerSeed[] = [
  {
    key: 'construmat-porto',
    displayName: 'Construmat Porto Lda',
    legalName: 'Construmat Porto, Materiais de Construção, Lda',
    orgKey: 'iberia',
    country: 'PT',
    language: 'pt',
    segment: 'standard',
    domain: 'construmat-porto.test',
    primaryEmail: 'compras@construmat-porto.test',
    primaryPhone: '+351 220 000 101',
    taxId: 'PT509000101',
    address: { addressLine1: 'Rua de Costa Cabral 1450', city: 'Porto', postalCode: '4200-227', region: 'Porto' },
    contact: { firstName: 'Rui', lastName: 'Carvalho', jobTitle: 'Responsável de compras', email: 'rui.carvalho@construmat-porto.test', phone: '+351 912 000 101' },
    role: 'act_1',
  },
  {
    key: 'budmax-hurt',
    displayName: 'BudMax Hurt Sp. z o.o.',
    legalName: 'BudMax Hurt Spółka z ograniczoną odpowiedzialnością',
    orgKey: 'pl',
    country: 'PL',
    language: 'pl',
    segment: 'strategic',
    domain: 'budmax-hurt.test',
    primaryEmail: 'zakupy@budmax-hurt.test',
    primaryPhone: '+48 61 000 02 02',
    taxId: 'PL7790000202',
    address: { addressLine1: 'ul. Głogowska 210', city: 'Poznań', postalCode: '60-104', region: 'wielkopolskie' },
    contact: { firstName: 'Tomasz', lastName: 'Wiśniewski', jobTitle: 'Kierownik działu reklamacji', email: 'tomasz.wisniewski@budmax-hurt.test', phone: '+48 600 000 202' },
    role: 'act_2_act_3',
  },
  {
    key: 'materiale-cluj',
    displayName: 'Materiale Constructii Cluj SRL',
    legalName: 'Materiale Constructii Cluj S.R.L.',
    orgKey: 'ro',
    country: 'RO',
    language: 'ro',
    segment: 'standard',
    domain: 'materiale-cluj.test',
    primaryEmail: 'achizitii@materiale-cluj.test',
    primaryPhone: '+40 264 000 303',
    taxId: 'RO30000303',
    address: { addressLine1: 'Calea Florești 78', city: 'Cluj-Napoca', postalCode: '400509', region: 'Cluj' },
    contact: { firstName: 'Andrei', lastName: 'Popescu', jobTitle: 'Manager achiziții', email: 'andrei.popescu@materiale-cluj.test', phone: '+40 740 000 303' },
    role: 'act_3',
  },
  {
    key: 'ferreteria-levante',
    displayName: 'Ferreteria Levante SL',
    legalName: 'Ferretería Levante, S.L.',
    orgKey: 'iberia',
    country: 'ES',
    language: 'es',
    segment: 'standard',
    domain: 'ferreteria-levante.test',
    primaryEmail: 'pedidos@ferreteria-levante.test',
    primaryPhone: '+34 960 000 404',
    taxId: 'ESB46000404',
    address: { addressLine1: 'Avenida del Puerto 155', city: 'Valencia', postalCode: '46023', region: 'Comunidad Valenciana' },
    contact: { firstName: 'Lucía', lastName: 'Martínez', jobTitle: 'Jefa de compras', email: 'lucia.martinez@ferreteria-levante.test', phone: '+34 600 000 404' },
    role: 'background',
  },
  {
    key: 'okna-serwis-krakow',
    displayName: 'Okna-Serwis Kraków',
    legalName: 'Okna-Serwis Kraków s.c.',
    orgKey: 'pl',
    country: 'PL',
    language: 'pl',
    segment: 'standard',
    domain: 'okna-serwis-krakow.test',
    primaryEmail: 'biuro@okna-serwis-krakow.test',
    primaryPhone: '+48 12 000 05 05',
    taxId: 'PL6760000505',
    address: { addressLine1: 'ul. Wielicka 72', city: 'Kraków', postalCode: '30-552', region: 'małopolskie' },
    contact: { firstName: 'Katarzyna', lastName: 'Nowak', jobTitle: 'Właścicielka', email: 'katarzyna.nowak@okna-serwis-krakow.test', phone: '+48 600 000 505' },
    role: 'background',
  },
]

export function findNordisCustomerByEmail(email: string): NordisCustomerSeed | null {
  const domain = email.split('@')[1]?.trim().toLowerCase() ?? ''
  if (!domain) return null
  return NORDIS_CUSTOMERS.find((customer) => customer.domain === domain) ?? null
}
