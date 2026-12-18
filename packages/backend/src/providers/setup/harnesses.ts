import { homedir } from 'node:os'
import { join } from 'node:path'
import { readdirSync } from 'node:fs'
import { executable } from '../worker.js'

export const prefix = 'endash.providers.'
export const harnesses = {
  claude: { package: '@anthropic-ai/claude-code', login: ['auth','login'], update: ['update'] },
  codex: { package: '@openai/codex', login: ['login'], update: ['update'] },
  opencode: { package: 'opencode-ai', login: ['auth','login'], update: ['upgrade'] },
  antigravity: { package: null, login: ['login','--no-browser'], update: ['update'] },
}
export type Harness = keyof typeof harnesses
export function isHarness(name: string): name is Harness {
  return Object.hasOwn(harnesses, name)
}

export function locate(name: string) {
  if (name === 'antigravity') name = 'agy'
  if (name.startsWith('/')) return executable(name)
  const env = executable(name)
  if (env) return env
  const home = homedir()
  const dirs = ['.local/bin','.claude/local','.opencode/bin','.npm-global/bin','.bun/bin','.volta/bin',
    '.local/share/pnpm','.local/share/mise/shims','bin'].map(dir => join(home,dir))
  const nvm = join(home,'.nvm/versions/node')
  try {
    for (const version of readdirSync(nvm).sort().reverse()) dirs.push(join(nvm,version,'bin'))
  } catch {}
  dirs.push('/usr/local/bin','/usr/bin','/snap/bin')
  for (const dir of dirs) {
    const path = executable(join(dir, name))
    if (path) return path
  }
}

export function environment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { DISABLE_AUTOUPDATER: '1', OPENCODE_DISABLE_AUTOUPDATE: '1', NO_COLOR: '1' }
  for (const key of ['PATH','HOME','USER','LOGNAME','SHELL','LANG','LC_ALL','DISPLAY','WAYLAND_DISPLAY',
    'DBUS_SESSION_BUS_ADDRESS','XAUTHORITY','XDG_RUNTIME_DIR','XDG_CONFIG_HOME','XDG_DATA_HOME','XDG_CACHE_HOME',
    'CODEX_HOME','CLAUDE_CONFIG_DIR','HTTPS_PROXY','HTTP_PROXY','NO_PROXY','SSL_CERT_FILE','NODE_EXTRA_CA_CERTS']) {
    if (process.env[key]) env[key] = process.env[key]
  }
  return env
}
