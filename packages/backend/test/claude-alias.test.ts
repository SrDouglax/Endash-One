import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ClaudeAlias } from '../dist/providers/setup/models.js'

test('names a Claude Code alias after the model it resolves to', () => {
  const row = ClaudeAlias.row('claude', { value: 'opus', displayName: 'Opus', resolvedModel: 'claude-opus-5-5', supportsEffort: true })
  assert.equal(row.name, 'Opus 5.5')
  assert.equal(row.resolves, 'claude-opus-5-5')
  assert.deepEqual(row.capabilities, ['reasoning'])
  assert.equal(ClaudeAlias.name('claude-sonnet-5-20261001'), 'Sonnet 5')
})

test('marks the default alias as recommended instead of naming it Default', () => {
  const row = ClaudeAlias.row('claude', { value: 'default', displayName: 'Default (recommended)', resolvedModel: 'claude-fable-5-2' })
  assert.equal(row.name, 'Fable 5.2')
  assert.deepEqual(row.capabilities, ['recommended'])
})

test('matches resolved ids to OpenRouter ids for context and prices', () => {
  assert.equal(ClaudeAlias.routerId('claude-opus-5-5'), 'claude-opus-5.5')
  assert.equal(ClaudeAlias.routerId('claude-haiku-4-5-20251001'), 'claude-haiku-4.5')
  assert.equal(ClaudeAlias.routerId('claude-sonnet-5'), 'claude-sonnet-5')
})

test('keeps the Claude Code name when the alias does not resolve', () => {
  assert.equal(ClaudeAlias.row('claude', { value: 'custom', displayName: 'Custom' }).name, 'Custom')
  assert.equal(ClaudeAlias.name('gpt-6'), null)
})
