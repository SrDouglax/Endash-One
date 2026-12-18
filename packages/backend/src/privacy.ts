import { homedir } from 'node:os'

export function scrub(value: string) {
  return value
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/gi, '[redacted]')
    .replace(/\b(?:Bearer|Basic)\s+[^\s"']+/gi, '[redacted]')
    .replace(/\b(?:[sr]k_(?:live|test)_[\w-]+|glpat-[\w-]+|hf_[\w-]+|npm_[\w-]+|ya29\.[\w.-]+|sk-[\w-]{8,}|gh[pousr]_[\w-]+|github_pat_[\w-]+|xox[baprs]-[\w-]+|AIza[\w-]{20,}|AKIA[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\.[\w-]+)/g, '[redacted]')
    .replace(/(\b[\w-]*(?:api[_-]?key|access[_-]?key|token|password|passwd|secret|authorization|cookie|credential|private[_-]?key)[\w-]*["']?\s*[:=]\s*)(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\s,;}&]+)/gi, '$1"[redacted]"')
    .replace(/(\b(?:password|passwd|token|secret|api key|access key)\s+(?:is|was)\s+)[^\s,;]+/gi, '$1[redacted]')
    .replace(/(?<![\w+/])(?=[A-Za-z0-9+/]{0,39}[0-9+/])(?=[A-Za-z0-9+/]{0,39}[A-Z])(?=[A-Za-z0-9+/]{0,39}[a-z])[A-Za-z0-9+/]{40}(?![\w+/])/g, '[redacted]')
    .replace(/(--(?:api-key|token|password|secret)\s+)\S+/gi, '$1[redacted]')
    .replace(/(\b\w{1,32}:\/\/)[^/\s@]+@/g, '$1[redacted]@')
}

export function anonymous(value: string) {
  return scrub(value).replaceAll(homedir(), '[home]').replace(/\/(home|Users)\/[^\s"']+/g, '[home]')
}

export function credentialFile(name: string) {
  return /^(?:\.env(?:\..*)?|.*(?:auth|credentials?|secret|password|token|private[-_]?key).*|id_(?:rsa|ed25519).*|.*\.(?:pem|key|p12))$/i.test(name)
}
