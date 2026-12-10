import assert from 'node:assert/strict'
import { execFileSync, execSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import type { DiffLine, Explanation } from './api-types.ts'
import { applyPlan, createPlan, explain, explainAI } from './client.ts'
import { evidenceText, planned } from './plan.ts'
import { startServer } from './server.ts'

const diff: DiffLine[] = [
  { op: '~', text: '2 unchanged lines' },
  { op: '=', text: 'c' },
  { op: '-', text: 'd' },
  { op: '+', text: 'D' },
  { op: '=', text: 'e' },
  { op: '~', text: '1 unchanged line' },
]

test('rebuilds the planned file, keeping line endings and the last newline', () => {
  assert.equal(planned('a\nb\nc\nd\ne\nf\n', diff), 'a\nb\nc\nD\ne\nf\n')
  assert.equal(planned('a\r\nb\r\nc\r\nd\r\ne\r\nf', diff), 'a\r\nb\r\nc\r\nD\r\ne\r\nf')
  assert.equal(planned('a\n', []), 'a\n')
})

test('refuses a diff made from another version of the file', () => {
  assert.throws(() => planned('a\nb\nc\nchanged\ne\nf\n', diff), /plan the change again/)
  assert.throws(() => planned('a\n', diff), /plan the change again/)
})

test('shows the whole payload before it can be sent', () => {
  const explanation: Explanation = {
    evidence: {
      package: 'zod',
      from: '3.0.0',
      to: '4.0.0',
      scanned: true,
      used: ['z'],
      excerpts: [],
      omittedVersions: 0,
      api: { partial: false, allSymbols: false, changes: [], removed: 0, changed: 0, added: 0, omitted: 0 },
      notes: [],
      advisories: [],
    },
    payload: { system: 'the system text', prompt: 'the prompt text', hash: 'h' },
    provider: { name: 'anthropic', model: 'some-model' },
  }
  const shown = evidenceText(explanation)
  assert.match(shown, /Nothing has been sent/)
  assert.match(shown, /anthropic \(some-model\)/)
  assert.ok(shown.includes('the system text\n\nthe prompt text'))
})

test('says before sending which vulnerabilities the upgrade fixes', () => {
  const explanation = {
    evidence: {
      package: 'lodash',
      from: '4.17.20',
      to: '4.17.21',
      notes: [],
      omittedVersions: 0,
      advisories: [
        { ref: 'V1', id: 'GHSA-a', aliases: [], severity: 'high', summary: 'Injection', fixed: '4.17.21', fixedByUpgrade: true, known: true },
        { ref: 'V2', id: 'GHSA-b', aliases: [], severity: 'medium', summary: 'Pollution', fixed: '4.18.0', fixedByUpgrade: false, known: true },
      ],
    },
    payload: { system: 's', prompt: 'p', hash: 'h' },
    provider: null,
  } as unknown as Explanation
  const shown = evidenceText(explanation)
  assert.match(shown, /Security: 4\.17\.20 has 2 known vulnerabilities; 4\.17\.21 fixes 1 of them\./)
  assert.match(shown, /\[V2\] medium GHSA-b: Pollution \(not fixed, first fixed in 4\.18\.0\)/)
})

test('writes with the origin deplens requires, and reports its errors', async (t) => {
  const answer = new Response(JSON.stringify({ error: 'the working tree has uncommitted changes' }), { status: 409 })
  const fetched = t.mock.method(globalThis, 'fetch', async () => answer)
  const origin = '127.0.0.1:4317'
  await assert.rejects(applyPlan({ origin, token: 't' }, 'abc'), /uncommitted changes/)

  const [url, init] = fetched.mock.calls[0]!.arguments
  assert.equal(url, `${origin}/api/plans/abc/apply`)
  assert.deepEqual(init?.headers, { 'Content-Type': 'application/json', Origin: origin, Authorization: 'Bearer t' })
  assert.equal(init?.redirect, 'error')
})

// Set DEPLENS_BIN to check against a real deplens. It needs npm, git and the
// network; nothing is sent to an AI provider.
const bin = process.env['DEPLENS_BIN']

test('plans, explains and applies a change with a real deplens', { skip: !bin }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'deplens-plan-'))
  const git = (...args: string[]) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  const manifest = join(dir, 'package.json')
  writeFileSync(manifest, '{\n  "name": "fixture",\n  "version": "1.0.0",\n  "dependencies": {\n    "is-number": "^7.0.0"\n  }\n}\n')
  execSync('npm install --package-lock-only --ignore-scripts --no-audit --no-fund', { cwd: dir, stdio: 'ignore' })
  git('init', '-q', '-b', 'main')
  git('config', 'user.name', 'test')
  git('config', 'user.email', 'test@example.invalid')
  git('config', 'commit.gpgsign', 'false')
  git('config', 'core.autocrlf', 'false')
  git('add', 'package.json', 'package-lock.json')
  git('commit', '-q', '-m', 'init')

  const server = startServer({ command: bin!, args: ['ui', '-no-open', '-json', '-dir', dir], cwd: dir, log: () => {}, onExit: () => {} })
  try {
    const session = await server.ready
    const before = readFileSync(manifest, 'utf8')
    const plan = await createPlan(session, { kind: 'update', package: 'is-number', spec: '^6.0.0' })
    assert.equal(readFileSync(manifest, 'utf8'), before, 'planning writes nothing')

    const [file] = plan.files.filter((f) => !f.lockfile)
    const after = planned(before, file!.diff)
    assert.equal(after, before.replace('^7.0.0', '^6.0.0'))

    const explanation = await explain(session, plan.id, 'is-number')
    assert.ok(explanation.payload.prompt.length > 0)
    // A payload other than the one shown is refused, so nothing is sent.
    await assert.rejects(
      explainAI(session, plan.id, { package: 'is-number', payloadHash: 'not-shown', provider: 'none', model: 'none' }),
    )

    const result = await applyPlan(session, plan.id)
    assert.equal(git('symbolic-ref', '--short', 'HEAD'), result.branch)
    assert.equal(readFileSync(manifest, 'utf8'), after)
  } finally {
    await server.stop()
    rmSync(dir, { recursive: true, force: true })
  }
})
