import assert from 'node:assert/strict'
import { test } from 'node:test'
import { declarations } from './manifest.ts'

test('finds declared dependencies and resolves aliases', () => {
  const text = `{
  // comments are tolerated
  "name": "zod",
  "scripts": { "zod": "x" },
  "dependencies": { "zod": "^3", "old-react": "npm:react@17", "ui": "npm:@scope/ui@1" },
  "devDependencies": { "vitest": "catalog:" }
}`
  const found = declarations(text)
  assert.deepEqual(
    found.map((d) => [d.key, d.name]),
    [['zod', 'zod'], ['old-react', 'react'], ['ui', '@scope/ui'], ['vitest', 'vitest']],
  )
  assert.equal(text.slice(found[0]!.start, found[0]!.end), '"zod"')
})

test('accepts a file that is not an object', () => {
  assert.deepEqual(declarations(''), [])
  assert.deepEqual(declarations('[1]'), [])
})
