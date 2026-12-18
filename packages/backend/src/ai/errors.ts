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
  if (error instanceof Error && 'code' in error) {
    if (error.code === 'ENOENT') return notice('tools.fileMissing')
    if (error.code === 'EACCES' || error.code === 'EPERM') return notice('permissions.denied')
    if (error.code === 'EISDIR' || error.code === 'ENOTDIR') return notice('tools.invalidFile')
    if (error.code === 'ENOSPC') return notice('tools.diskFull')
  }
  return error instanceof Rejected ? notice(error.key, error.params) : notice('ai.operationFailed')
}
