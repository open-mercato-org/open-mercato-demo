import { createHash } from 'node:crypto'
import { canonicalVersionContentJson, type VersionContentSource } from './versionContent'

export function computeContentHash(source: VersionContentSource): string {
  return createHash('sha256').update(canonicalVersionContentJson(source)).digest('hex')
}

export function isSameContent(left: VersionContentSource, right: VersionContentSource): boolean {
  return computeContentHash(left) === computeContentHash(right)
}
