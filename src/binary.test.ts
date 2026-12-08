import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { after, test } from 'node:test'
import { findBinary } from './binary.ts'

const root = mkdtempSync(join(tmpdir(), 'deplens-bin-'))
after(() => rmSync(root, { recursive: true, force: true }))

const platform = process.platform
const name = platform === 'win32' ? 'deplens.exe' : 'deplens'

function executable(...parts: string[]): string {
  const dir = join(root, ...parts)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, name)
  writeFileSync(file, '')
  chmodSync(file, 0o755)
  return file
}

const configured = executable('configured')
const bundled = executable('extension', 'bin')
const onPath = executable('path')
const empty = join(root, 'empty')
const base = { configured: '', extensionDir: empty, path: join(root, 'path'), platform }

test('prefers the configured, then the bundled, then PATH', () => {
  const extensionDir = join(root, 'extension')
  assert.equal(findBinary({ ...base, extensionDir, configured }), configured)
  assert.equal(findBinary({ ...base, extensionDir }), bundled)
  assert.equal(findBinary(base), onPath)
})

test('rejects a relative or missing configured path', () => {
  assert.throws(() => findBinary({ ...base, configured: name }), /absolute/)
  assert.throws(() => findBinary({ ...base, configured: join(empty, name) }), /not an executable/)
})

test('ignores relative PATH entries', () => {
  const previous = process.cwd()
  process.chdir(join(root, 'path'))
  try {
    assert.throws(() => findBinary({ ...base, path: ['.', ''].join(delimiter) }), /not found/)
  } finally {
    process.chdir(previous)
  }
})
