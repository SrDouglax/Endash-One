import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const sandbox = mkdtempSync(join(tmpdir(), 'endash-assets-'))
process.env.HOME = join(sandbox, 'user')
mkdirSync(process.env.HOME)

const { Assets } = await import('../dist/extensions/assets.js')
const { ExtensionRegistry } = await import('../dist/extensions/registry.js')

let count = 0

function setup() {
  const root = join(sandbox, 'case-' + count++)
  const user = join(root, 'user')
  const home = { app: join(root, 'app'), state: join(root, 'state'), memory: '', worktrees: '', checkpoints: '', logs: '' }
  for (const dir of [join(home.app, 'themes'), join(home.app, 'skills'), home.state, user]) mkdirSync(dir, { recursive: true })
  process.env.HOME = user
  const assets = new Assets(home, new ExtensionRegistry(() => true), { publish() {} }, { error() {} })
  return { assets, home, user }
}

function skill(folder: string, name: string, body = 'Body') {
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'SKILL.md'), '---\nname: ' + name + '\ndescription: ' + name + ' skill\n---\n' + body)
}

function trash(home: { state: string }) {
  const folder = join(home.state, 'trash', 'skills')
  return existsSync(folder) ? readdirSync(folder) : []
}

test('discovers skills from every source and locks Codex system skills', () => {
  const { assets, home, user } = setup()
  skill(join(home.app, 'skills', 'local'), 'local')
  skill(join(user, '.claude', 'skills', 'review'), 'review')
  skill(join(user, '.codex', 'skills', 'plan'), 'plan')
  skill(join(user, '.codex', 'skills', '.system', 'core'), 'core')
  assets.refresh()
  const byId = Object.fromEntries(assets.list().map((item: { id: string }) => [item.id, item]))
  assert.deepEqual(Object.keys(byId).sort(), ['claude.review', 'codex.core', 'codex.plan', 'endash.local'])
  assert.equal(byId['codex.core'].removable, false)
  assert.equal(byId['codex.plan'].removable, true)
  assert.throws(() => assets.remove('codex.core'), { key: 'plugins.skillLocked' })
  assert.ok(existsSync(join(user, '.codex', 'skills', '.system', 'core', 'SKILL.md')))
  assert.deepEqual(trash(home), [])
})

test('removing a symlinked skill moves the link and keeps its target', () => {
  const { assets, home, user } = setup()
  const target = join(user, 'shared', 'design')
  skill(target, 'design')
  mkdirSync(join(user, '.claude', 'skills'), { recursive: true })
  const link = join(user, '.claude', 'skills', 'design')
  symlinkSync(target, link)
  assets.refresh()
  assets.remove('claude.design')
  assert.equal(lstatSync(link, { throwIfNoEntry: false }), undefined)
  assert.ok(existsSync(join(target, 'SKILL.md')))
  const [moved] = trash(home)
  assert.ok(moved?.startsWith('claude.design-'))
  const stored = join(home.state, 'trash', 'skills', moved!)
  assert.ok(lstatSync(stored).isSymbolicLink())
  assert.equal(readlinkSync(stored), target)
  assert.equal(assets.list().length, 0)
})

test('removing a skill moves the folder that was loaded when two folders share a name', () => {
  const { assets, home, user } = setup()
  const skills = join(user, '.claude', 'skills')
  skill(join(skills, 'first'), 'twin', 'First')
  skill(join(skills, 'second'), 'twin', 'Second')
  assets.refresh()
  const loaded = assets.get('claude.twin').content === 'First' ? 'first' : 'second'
  const other = loaded === 'first' ? 'second' : 'first'
  assets.remove('claude.twin')
  assert.equal(existsSync(join(skills, loaded)), false)
  assert.ok(existsSync(join(skills, other, 'SKILL.md')))
  assert.equal(trash(home).length, 1)
})

test('disabling persists and removal clears the disabled entry', () => {
  const { assets, home } = setup()
  skill(join(home.app, 'skills', 'notes'), 'notes')
  assets.refresh()
  assets.enable('endash.notes', false)
  assert.equal(assets.get('endash.notes').enabled, false)
  const file = join(home.state, 'skills-disabled.json')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), ['endash.notes'])
  assert.equal(lstatSync(file).mode & 0o777, 0o600)
  assets.remove('endash.notes')
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), [])
  assert.throws(() => assets.get('endash.notes'), { key: 'plugins.unknownSkill' })
})

test('rejects unknown and traversal ids without touching the disk', () => {
  const { assets, home, user } = setup()
  skill(join(user, '.claude', 'skills', 'keep'), 'keep')
  assets.refresh()
  for (const id of ['../keep', 'claude.keep/../../x', 'claude.missing', '']) {
    assert.throws(() => assets.remove(id), { key: 'plugins.unknownSkill' })
    assert.throws(() => assets.enable(id, false), { key: 'plugins.unknownSkill' })
  }
  assert.ok(existsSync(join(user, '.claude', 'skills', 'keep', 'SKILL.md')))
  assert.deepEqual(trash(home), [])
  assert.equal(existsSync(join(home.state, 'skills-disabled.json')), false)
})
