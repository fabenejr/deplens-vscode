import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Overview, VulnerabilityReport, VulnerableItem } from './api-types.ts'
import type { Snapshot } from './client.ts'
import { workspaces } from './deps.ts'
import { groupProblems, vulnerabilityNotice } from './problems.ts'

const overview = {
  ecosystem: { manifest: 'package.json' },
  capabilities: { operations: ['update', 'remove'] },
  workspaces: [
    { id: 'ws:.', label: 'app', path: '.' },
    { id: 'ws:web', label: 'web', path: 'apps/web' },
  ],
} as unknown as Overview

const lodash: VulnerableItem = {
  name: 'lodash',
  version: '4.17.20',
  severity: 'high',
  advisories: [
    { id: 'GHSA-35jh-r3h4-6jhm', aliases: ['CVE-2021-23337'], severity: 'high', summary: 'Command Injection in lodash', fixed: '4.17.21', url: 'https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm' },
    { id: 'GHSA-29mw-wpgm-hmr9', aliases: [], severity: 'medium', summary: 'ReDoS', fixed: '4.17.21', url: 'https://osv.dev/vulnerability/GHSA-29mw-wpgm-hmr9' },
  ],
  fixed: '4.17.21',
  fixesAll: true,
  direct: true,
  workspaces: ['app'],
  via: [],
  fix: { kind: 'update', package: 'lodash', spec: '^4.17.21' },
}

const qs: VulnerableItem = {
  name: 'qs',
  version: '6.7.0',
  severity: 'medium',
  advisories: [{ id: 'GHSA-x', aliases: [], severity: 'medium', summary: 'DoS', url: 'https://osv.dev/vulnerability/GHSA-x' }],
  fixesAll: false,
  direct: false,
  workspaces: ['app', 'web'],
  via: ['express'],
}

function snapshot(report?: VulnerabilityReport): Snapshot {
  return { overview, drift: [], duplicates: [], peers: [], deprecated: [], undeclared: [], vulnerabilities: report }
}

const report: VulnerabilityReport = { source: 'osv', status: 'ok', checked: 50, unchecked: 0, items: [lodash, qs] }

test('vulnerable packages come first, marked where they are declared', () => {
  const [group] = groupProblems(snapshot(report))
  assert.equal(group?.title, 'Vulnerable packages')
  const [direct, transitive] = group?.problems ?? []

  assert.equal(direct?.severity, 'warning')
  assert.equal(direct?.description, '4.17.20 · high · fixed in 4.17.21')
  assert.deepEqual(direct?.locations, [
    {
      file: 'package.json',
      dependency: 'lodash',
      message: 'lodash@4.17.20 has 2 known vulnerabilities (high: CVE-2021-23337, GHSA-29mw-wpgm-hmr9); fixed in 4.17.21.',
    },
  ])
  assert.deepEqual(direct?.plans?.[0]?.request, { kind: 'update', package: 'lodash', spec: '^4.17.21' })
  assert.deepEqual(direct?.link, { id: 'CVE-2021-23337', url: 'https://osv.dev/vulnerability/GHSA-35jh-r3h4-6jhm' })
  assert.match(direct?.detail ?? '', /high GHSA-35jh-r3h4-6jhm \(CVE-2021-23337\): Command Injection in lodash Fixed in 4.17.21\./)

  // Medium is information; it is shown on the dependency that brings it in.
  assert.equal(transitive?.severity, 'information')
  assert.deepEqual(
    transitive?.locations.map((l) => [l.file, l.dependency]),
    [
      ['package.json', 'express'],
      ['apps/web/package.json', 'express'],
    ],
  )
  assert.deepEqual(transitive?.plans?.map((p) => p.request), [{ kind: 'update', package: 'express' }])
  assert.equal(transitive?.change, 'update')
  assert.match(transitive?.detail ?? '', /Brought in by express\./)
})

test('no update plans when deplens cannot update', () => {
  const noUpdate = { ...overview, capabilities: { operations: [] } } as unknown as Overview
  const { fix: _fix, ...noFix } = lodash
  const [group] = groupProblems({ ...snapshot({ ...report, items: [noFix, qs] }), overview: noUpdate })
  assert.deepEqual(
    group?.problems.map((p) => p.change),
    [false, false],
  )
})

test('an older deplens, or a clean report, adds no group', () => {
  assert.deepEqual(groupProblems(snapshot()), [])
  assert.deepEqual(groupProblems(snapshot({ ...report, items: [] })), [])
})

test('dependencies get a note and the fix to plan', () => {
  const groups = groupProblems(snapshot(report))
  const details = [
    { name: 'lodash', dependents: [{ from: 'ws:.', to: 'l', kind: 'prod' }], nodes: { l: { version: '4.17.20' } } },
    { name: 'express', dependents: [{ from: 'ws:web', to: 'e', kind: 'prod' }], nodes: { e: { version: '4.17.1' } } },
  ]
  const [root, web] = workspaces(overview, details as never, groups)
  assert.deepEqual(root?.dependencies[0]?.notes, ['vulnerable (high)'])
  assert.equal(root?.dependencies[0]?.warning, true)
  assert.equal(root?.dependencies[0]?.plans?.[0]?.label, 'Update lodash to ^4.17.21')
  assert.deepEqual(web?.dependencies[0]?.notes, ['brings in vulnerable qs@6.7.0 (medium)'])
  assert.equal(web?.dependencies[0]?.warning, false)
})

test('says when vulnerabilities were not checked', () => {
  assert.equal(vulnerabilityNotice(undefined), undefined)
  assert.equal(vulnerabilityNotice(report), undefined)
  assert.equal(vulnerabilityNotice({ ...report, status: 'offline', items: [] }), 'Vulnerabilities not checked: OSV.dev could not be reached.')
  assert.equal(vulnerabilityNotice({ ...report, source: 'snyk', status: 'error', error: 'Snyk: not signed in', items: [] }), 'Vulnerabilities not checked: Snyk: not signed in.')
  assert.equal(vulnerabilityNotice({ ...report, status: 'partial', unchecked: 3 }), '3 package versions were not checked for vulnerabilities.')
  assert.equal(vulnerabilityNotice({ ...report, status: 'checking', items: [] }), 'Checking OSV.dev for known vulnerabilities…')
})
