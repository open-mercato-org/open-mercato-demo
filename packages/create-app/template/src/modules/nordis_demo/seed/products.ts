export type NordisProductKind = 'summer_foam' | 'winter_foam' | 'all_season_foam' | 'sealant' | 'window_system' | 'accessory'

export type NordisProductSeed = {
  sku: string
  title: string
  kind: NordisProductKind
  applicationTempC: { minC: number; maxC: number } | null
  unitPriceNet: number
  unit: string
  datasheet: string
}

export const NORDIS_PRODUCTS: readonly NordisProductSeed[] = [
  { sku: 'FOAM-PRO65-S', title: 'Piana montażowa PRO 65', kind: 'summer_foam', applicationTempC: { minC: 5, maxC: 35 }, unitPriceNet: 9.8, unit: 'pc', datasheet: 'FOAM-PRO65-S.md' },
  { sku: 'FOAM-PRO65-W', title: 'Piana montażowa PRO 65 Winter', kind: 'winter_foam', applicationTempC: { minC: -10, maxC: 30 }, unitPriceNet: 10.9, unit: 'pc', datasheet: 'FOAM-PRO65-W.md' },
  { sku: 'FOAM-STD-S', title: 'Piana montażowa Standard', kind: 'summer_foam', applicationTempC: { minC: 5, maxC: 30 }, unitPriceNet: 6.4, unit: 'pc', datasheet: 'FOAM-STD-S.md' },
  { sku: 'FOAM-STD-W', title: 'Piana montażowa Standard Winter', kind: 'winter_foam', applicationTempC: { minC: -10, maxC: 25 }, unitPriceNet: 7.2, unit: 'pc', datasheet: 'FOAM-STD-W.md' },
  { sku: 'FOAM-ADH-1', title: 'Piana klejąca', kind: 'all_season_foam', applicationTempC: { minC: 0, maxC: 35 }, unitPriceNet: 11.5, unit: 'pc', datasheet: 'FOAM-ADH-1.md' },
  { sku: 'SIL-SAN-1', title: 'Silikon sanitarny', kind: 'sealant', applicationTempC: { minC: 5, maxC: 40 }, unitPriceNet: 5.9, unit: 'pc', datasheet: 'SIL-SAN-1.md' },
  { sku: 'ACR-1', title: 'Akryl uszczelniający', kind: 'sealant', applicationTempC: { minC: 5, maxC: 35 }, unitPriceNet: 3.7, unit: 'pc', datasheet: 'ACR-1.md' },
  { sku: 'WINS-TAPE-IN', title: 'Taśma okienna wewnętrzna', kind: 'window_system', applicationTempC: null, unitPriceNet: 14.2, unit: 'pc', datasheet: 'WINS-TAPE-IN.md' },
  { sku: 'WINS-TAPE-OUT', title: 'Taśma okienna zewnętrzna', kind: 'window_system', applicationTempC: null, unitPriceNet: 15.6, unit: 'pc', datasheet: 'WINS-TAPE-OUT.md' },
  { sku: 'WINS-FOIL-L', title: 'Folia w płynie', kind: 'window_system', applicationTempC: { minC: 5, maxC: 35 }, unitPriceNet: 18.3, unit: 'pc', datasheet: 'WINS-FOIL-L.md' },
  { sku: 'GUN-PRO', title: 'Pistolet do piany', kind: 'accessory', applicationTempC: null, unitPriceNet: 24.5, unit: 'pc', datasheet: 'GUN-PRO.md' },
  { sku: 'CLEAN-1', title: 'Czyścik do piany', kind: 'accessory', applicationTempC: null, unitPriceNet: 4.1, unit: 'pc', datasheet: 'CLEAN-1.md' },
]

export const NORDIS_CARTON_SIZE = 12

export function findNordisProduct(sku: string): NordisProductSeed | null {
  return NORDIS_PRODUCTS.find((product) => product.sku === sku) ?? null
}
