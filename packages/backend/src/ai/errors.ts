import type { Notice } from '@endash/protocol'

export function notice(key: string, params: Notice['params'] = {}): Notice {
  return { key, params }
}

export class Rejected extends Error {
  constructor(readonly key: string, readonly params: Notice['params'] = {}) {
    super(key)
  }
}

export function failure(error: unknown) {
  return error instanceof Rejected ? notice(error.key, error.params) : notice('ai.operationFailed')
}
