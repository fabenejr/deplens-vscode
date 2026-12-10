import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mcpFlags, mcpHelp, vulnSourceFlags } from './vulnsource.ts'

test('passes a vulnerability source only when it is not the default', () => {
  assert.deepEqual(vulnSourceFlags('osv'), [])
  assert.deepEqual(vulnSourceFlags('nonsense'), [])
  assert.deepEqual(vulnSourceFlags('snyk'), ['-vuln-source', 'snyk'])
  assert.deepEqual(vulnSourceFlags('off'), ['-vuln-source', 'off'])
})

test('gives deplens mcp only a flag it knows', async () => {
  const flags = vulnSourceFlags('off')
  assert.deepEqual(await mcpFlags(flags, async () => 'flags:\n  -vuln-source  osv, snyk or off'), flags)
  assert.deepEqual(await mcpFlags(flags, async () => 'flags:\n  -dir string'), [])
  assert.deepEqual(await mcpFlags(flags, () => Promise.reject(new Error('no deplens'))), [])
  assert.deepEqual(await mcpFlags([], () => assert.fail('no need to ask')), [])
  assert.equal(await mcpHelp('no-such-deplens'), '')
})
