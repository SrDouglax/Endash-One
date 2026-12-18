import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ResumeList } from '../dist/ai/resume.js'

function home() {
  const state = mkdtempSync(join(tmpdir(), 'endash-resume-'))
  return { state, done: () => rmSync(state, { recursive: true, force: true }) }
}

test('hands back the agents that were working at shutdown only once', () => {
  const h = home()
  const list = new ResumeList(h as never)
  list.save(['main', 'docs'])
  assert.deepEqual(list.take(), ['main', 'docs'])
  assert.deepEqual(list.take(), [])
  h.done()
})

test('saving an empty list forgets an older one', () => {
  const h = home()
  const list = new ResumeList(h as never)
  list.save(['main'])
  list.save([])
  assert.deepEqual(list.take(), [])
  h.done()
})
