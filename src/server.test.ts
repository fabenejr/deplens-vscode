import assert from 'node:assert/strict'
import { test } from 'node:test'
import { packageDetail, snapshot } from './client.ts'
import { groupProblems } from './problems.ts'
import { parseSession, startCompatible, startServer, UnsupportedFlag } from './server.ts'
import { whyChains } from './why.ts'

const token = 'ab'.repeat(32)
const session = { apiVersion: 1, version: '0.2.0', url: 'http://127.0.0.1:4317', token }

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

const announce = `console.log(${JSON.stringify(JSON.stringify(session))})`
const forever = `setInterval(() => {}, 1000)`

test('reads the session and logs only stderr', async () => {
  const { server, lines, exits } = fake(`console.error('serving #token=${token}'); ${announce}; ${forever}`)
  assert.deepEqual(await server.ready, { origin: session.url, token })
  await server.stop()
  assert.deepEqual(lines, ['serving #token=<redacted>'])
  assert.equal(exits(), 0, 'stop() is not an unexpected exit')
})

test('refuses a session it cannot trust, without repeating the token', () => {
  const parse = (change: object) => () => parseSession(JSON.stringify({ ...session, ...change }))
  assert.throws(parse({ apiVersion: 2 }), /API version 2/)
  assert.throws(parse({ url: 'http://example.com:80' }), /loopback/)
  assert.throws(parse({ token: 'short' }), /token/)
  assert.throws(() => parseSession(`open: ${token}`), (error: Error) => !error.message.includes(token))
})

test('says when deplens is too old', async () => {
  const { server } = fake(`console.error('flag provided but not defined: -json\\nUsage of ui:'); process.exit(2)`)
  await assert.rejects(server.ready, /too old/)
  await server.stop()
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

// Set DEPLENS_BIN and DEPLENS_FIXTURE (the pnpm test workspace of deplens) to
// check against a real deplens.
const { DEPLENS_BIN: bin, DEPLENS_FIXTURE: fixture } = process.env

test('finds the problems of a real deplens', { skip: !bin || !fixture }, async () => {
  const server = startServer({
    command: bin!,
    args: ['ui', '-no-open', '-json', '-dir', fixture!],
    cwd: fixture!,
    log: () => {},
    onExit: () => {},
  })
  try {
    const running = await server.ready
    const groups = groupProblems(await snapshot(running))
    const of = (title: string) => groups.find((g) => g.title === title)!.problems
    assert.deepEqual(of('Version drift')[0]!.locations.map((l) => l.file), ['apps/api/package.json', 'apps/web/package.json'])
    assert.equal(of('Deprecated')[0]!.locations[0]!.file, 'apps/web/package.json')
    assert.equal(of('Peer dependencies')[0]!.locations[0]!.dependency, '@testing-library/react-hooks')
    assert.deepEqual(of('Undeclared imports')[0]!.locations[0]!.line, 7)
    assert.ok(whyChains(await packageDetail(running, 'react')).includes('@fixture/web → react@19.1.0'))
    await assert.rejects(packageDetail(running, 'not-installed'), /not installed/)
  } finally {
    await server.stop()
  }
})

test('says when deplens cannot be shown in the editor', async () => {
  const { server } = fake(`console.error('flag provided but not defined: -embed'); process.exit(2)`)
  await assert.rejects(server.ready, (error) => error instanceof UnsupportedFlag && error.flag === '-embed')
})

/** A fake deplens that, like an older one, refuses the flags in unknown. */
function older(unknown: string[], optional: string[][], fixed: string[] = []) {
  const dropped: string[] = []
  const script = `const bad = process.argv.slice(1).find((a) => ${JSON.stringify(unknown)}.includes(a));
    if (bad) { console.error('flag provided but not defined: ' + bad); console.error('Usage of ui:'); process.exitCode = 2 }
    else { ${announce}; ${forever} }`
  const server = startCompatible({
    command: process.execPath,
    args: ['-e', script, '--', ...fixed],
    optional,
    onDropped: (flag) => dropped.push(flag),
    cwd: process.cwd(),
    log: () => {},
    onExit: () => {},
  })
  return { server, dropped }
}

test('leaves out the flags an older deplens does not know, for every caller at once', async () => {
  const { server, dropped } = older(['-embed', '-new'], [['-embed'], ['-new', 'x'], ['-known']])
  const [first, second] = await Promise.all([server.ready, server.ready])
  assert.deepEqual(first, { origin: session.url, token })
  assert.equal(second, first)
  assert.deepEqual(dropped, ['-embed', '-new'])
  assert.deepEqual(['-embed', '-new', '-known'].map(server.has), [false, false, true])
  await server.stop()
})

test('does not retry for a flag it cannot leave out', async () => {
  const { server, dropped } = older(['-dir'], [['-embed']], ['-dir', '.'])
  // Stopped even when the assertion fails, so a failure does not hang the tests.
  await assert.rejects(server.ready, UnsupportedFlag).finally(server.stop)
  assert.deepEqual(dropped, [])
})

test('gives deplens the extra environment and nothing of it to the log', async () => {
  const server = startServer({
    command: process.execPath,
    args: ['-e', `if (process.env.DEPLENS_TEST_KEY !== 'sk-secret') process.exit(3); ${announce}; ${forever}`],
    cwd: process.cwd(),
    env: { DEPLENS_TEST_KEY: 'sk-secret' },
    log: (line) => assert.ok(!line.includes('sk-secret')),
    onExit: () => {},
  })
  assert.deepEqual(await server.ready, { origin: session.url, token })
  await server.stop()
})
