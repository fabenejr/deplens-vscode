import assert from 'node:assert/strict'
import { test } from 'node:test'
import { snapshot } from './client.ts'
import { vulnerabilityNotice } from './problems.ts'

const session = { origin: 'http://127.0.0.1:1', token: 'ab'.repeat(32) }

test('only a deplens without the endpoint goes without a word about vulnerabilities', async (t) => {
  let status = 404
  t.mock.method(globalThis, 'fetch', async (url: string) =>
    url.endsWith('/api/vulnerabilities')
      ? new Response(JSON.stringify({ error: status === 404 ? 'unknown endpoint' : 'boom.' }), { status })
      : new Response('[]'),
  )
  assert.equal((await snapshot(session)).vulnerabilities, undefined)
  status = 500
  assert.equal(vulnerabilityNotice((await snapshot(session)).vulnerabilities), 'Vulnerabilities not checked: boom.')
})
