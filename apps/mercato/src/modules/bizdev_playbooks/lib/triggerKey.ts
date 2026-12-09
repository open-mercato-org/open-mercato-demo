import { LIMITS } from '../data/validators'

const TRIGGER_PREFIX = 'trigger:'

export function deriveTriggerKey(label: string): string {
  const slug = label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, LIMITS.triggerKey - TRIGGER_PREFIX.length)
    .replace(/_+$/g, '')
  return slug ? `${TRIGGER_PREFIX}${slug}` : ''
}
