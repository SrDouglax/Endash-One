import { Rejected } from './ai/errors.js'

export function nextRevision(current: number = 0, expected: number = 0) {
  if (expected !== current) throw new Rejected('settings.conflict', { revision: current })
  return current + 1
}
