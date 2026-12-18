import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = realpathSync(mkdtempSync(join(tmpdir(), 'endash-sandbox-')))
const user = join(root, 'home')
mkdirSync(user)
process.env.HOME = user

const { workerFiles, systemPath } = await import('../dist/core/sandbox.js')

let count = 0

function folder() {
  const path = join(root, 'case-' + count++)
  mkdirSync(path, { recursive: true })
  return path
}

function file(path: string) {
  writeFileSync(path, '')
  return path
}

function binds(args: string[]) {
  const result: string[] = []
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--ro-bind') {
      assert.equal(args[i + 1], args[i + 2])
      result.push(args[i + 1]!)
    }
  }
  return result
}

function env(args: string[], name: string) {
  const index = args.findIndex((arg, i) => arg === '--setenv' && args[i + 1] === name)
  return index < 0 ? undefined : args[index + 2]
}

test('a standalone binary mounts its own dash-prefixed helper files only', () => {
  const bin = folder()
  const binary = file(join(bin, 'codex'))
  const helper = file(join(bin, 'codex-code-mode-host'))
  file(join(bin, 'codexx'))
  file(join(bin, 'other-codex'))
  mkdirSync(join(bin, 'codex-dir'))
  symlinkSync(file(join(folder(), 'outside')), join(bin, 'codex-link'))
  const interpreter = file(join(folder(), 'node'))
  const args: string[] = []
  workerFiles(args, binary, '', [interpreter])
  assert.deepEqual(binds(args).sort(), [binary, helper, interpreter].sort())
  assert.equal(args.includes('--symlink'), false)
})

test('a symlinked binary mounts the real file and its helpers and links the original path', () => {
  const real = folder()
  const binary = file(join(real, 'claude'))
  const helper = file(join(real, 'claude-helper'))
  const links = folder()
  file(join(links, 'claude-decoy'))
  const link = join(links, 'claude')
  symlinkSync(binary, link)
  const args: string[] = []
  workerFiles(args, link, '', [])
  assert.deepEqual(binds(args).sort(), [binary, helper].sort())
  const index = args.indexOf('--symlink')
  assert.deepEqual(args.slice(index, index + 3), ['--symlink', binary, link])
})

test('a binary inside node_modules mounts the package tree without scanning siblings', () => {
  const project = folder()
  const bin = join(project, 'node_modules', 'pkg', 'bin')
  mkdirSync(bin, { recursive: true })
  const binary = file(join(bin, 'cli.js'))
  file(join(bin, 'cli.js-extra'))
  const args: string[] = []
  workerFiles(args, binary, '', [])
  assert.deepEqual(binds(args), [join(project, 'node_modules')])
})

test('sets HOME and a PATH made of unique interpreter folders and the system path', () => {
  const bin = folder()
  const binary = file(join(bin, 'tool'))
  const runtime = folder()
  const node = file(join(runtime, 'node'))
  const bun = file(join(runtime, 'bun'))
  const args: string[] = []
  workerFiles(args, binary, '', [node, bun, node])
  assert.equal(env(args, 'HOME'), user)
  assert.equal(env(args, 'PATH'), runtime + ':' + systemPath)
  assert.deepEqual(binds(args).sort(), [binary, bun, node].sort())
})

test('mounts only the credential files of the named provider when they are regular files', () => {
  mkdirSync(join(user, '.codex'), { recursive: true })
  mkdirSync(join(user, '.claude'), { recursive: true })
  const codexAuth = file(join(user, '.codex', 'auth.json'))
  file(join(user, '.codex', 'config.toml'))
  const claudeAuth = file(join(user, '.claude', '.credentials.json'))
  symlinkSync(claudeAuth, join(user, '.claude.json'))
  const binary = file(join(folder(), 'agent'))
  const codex: string[] = []
  workerFiles(codex, binary, 'endash.providers.codex', [])
  assert.deepEqual(binds(codex).filter((path) => path.startsWith(user)), [codexAuth])
  const claude: string[] = []
  workerFiles(claude, binary, 'claude', [])
  assert.deepEqual(binds(claude).filter((path) => path.startsWith(user)), [claudeAuth])
  const none: string[] = []
  workerFiles(none, binary, 'gemini', [])
  assert.deepEqual(binds(none).filter((path) => path.startsWith(user)), [])
})
