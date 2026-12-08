import assert from 'node:assert/strict'
import { test } from 'node:test'
import { startServer } from './server.ts'

const token = 'ab'.repeat(32)

// Node itself stands in for deplens.
function fake(script: string, options: { timeoutMs?: number } = {}) {
  const lines: string[] = []
  let exit: (code: number | null) => void
  const exited = new Promise<number | null>((resolve) => (exit = resolve))
  let exits = 0
  const server = startServer({
    command: process.execPath,
    args: ['-e', script],
    cwd: process.cwd(),
    log: (line) => lines.push(line),
    onExit: (code) => {
      exits++
      exit(code)
    },
    ...options,
  })
  return { server, lines, exited, exits: () => exits }
}

const announce = `process.stdout.write('open: http://127.0.0.1:4317/#token=${token}\\r\\n')`
const forever = `setInterval(() => {}, 1000)`

test('reads the address and keeps the token out of the log', async () => {
  const { server, lines, exits } = fake(`${announce}; ${forever}`)
  assert.deepEqual(await server.ready, { origin: 'http://127.0.0.1:4317', token })
  await server.stop()
  assert.deepEqual(lines, ['open: http://127.0.0.1:4317/#token=<redacted>'])
  assert.equal(exits(), 0, 'stop() is not an unexpected exit')
})

test('reports the error deplens printed when it exits early', async () => {
  const { server } = fake(`console.error('deplens: no lockfile found'); process.exit(2)`)
  await assert.rejects(server.ready, /no lockfile found/)
  await server.stop()
})

test('notifies when a ready server stops on its own', async () => {
  const { server, exited } = fake(`${announce}; setTimeout(() => process.exit(3), 100)`)
  await server.ready
  assert.equal(await exited, 3)
})

test('gives up after the timeout', async () => {
  const { server } = fake(forever, { timeoutMs: 200 })
  await assert.rejects(server.ready, /did not start/)
  await server.stop()
})

test('rejects when the executable cannot be run', async () => {
  const server = startServer({
    command: `${process.cwd()}/does-not-exist`,
    args: [],
    cwd: process.cwd(),
    log: () => {},
    onExit: () => {},
  })
  await assert.rejects(server.ready, /ENOENT/)
  await server.stop()
})

// Set DEPLENS_BIN and DEPLENS_FIXTURE to check against a real deplens.
const { DEPLENS_BIN: bin, DEPLENS_FIXTURE: fixture } = process.env

test('serves the API of a real deplens', { skip: !bin || !fixture }, async () => {
  const server = startServer({
    command: bin!,
    args: ['ui', '-no-open', '-dir', fixture!],
    cwd: fixture!,
    log: () => {},
    onExit: () => {},
  })
  try {
    const session = await server.ready
    const response = await fetch(`${session.origin}/api/overview`, {
      headers: { Authorization: `Bearer ${session.token}` },
    })
    assert.equal(response.status, 200)
  } finally {
    await server.stop()
  }
})
