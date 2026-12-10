import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Overview, PackageDetail } from './api-types.ts'
import { annotation, importedPackage, references, workspaces } from './deps.ts'
import type { Group } from './problems.ts'

const overview = {
  ecosystem: { manifest: 'package.json' },
  workspaces: [
    { id: 'ws:.', label: 'root', path: '.' },
    { id: 'ws:web', label: 'web', path: 'apps/web' },
  ],
} as unknown as Overview

const react = {
  name: 'react',
  dependents: [
    { from: 'ws:web', to: 'react@19', kind: 'prod', specifier: '^19.0.0' },
    { from: 'react-dom@19', to: 'react@19', kind: 'peer' },
  ],
  nodes: { 'react@19': { version: '19.1.0' } },
} as unknown as PackageDetail

const groups: Group[] = [
  {
    title: 'Version drift',
    problems: [
      {
        title: 'react',
        description: '18.3.1, 19.1.0',
        detail: '',
        packageName: 'react',
        severity: 'warning',
        change: 'align',
        locations: [{ file: 'apps/web/package.json', dependency: 'react', message: '' }],
      },
    ],
  },
]

test('lists what each workspace declares, with its problems', () => {
  const [web, ...rest] = workspaces(overview, [react], groups)
  assert.equal(rest.length, 0, 'a workspace with no dependencies is left out')
  assert.equal(web!.manifest, 'apps/web/package.json')
  const [dependency] = web!.dependencies
  assert.equal(dependency!.change, 'align')
  assert.equal(annotation(dependency!), '⚠ 19.1.0 · drift: 18.3.1, 19.1.0')
})

test('lists only the imports of the workspace that declares it', () => {
  const ref = (workspace: string, version: string, file: string) => ({ workspace, version, file })
  const detail = {
    usage: {
      references: [ref('web', '19.1.0', 'a.ts'), ref('ui', '19.1.0', 'b.ts'), ref('web', '18.3.1', 'c.ts')],
    },
  } as unknown as PackageDetail
  const [web] = workspaces(overview, [react], groups)
  assert.deepEqual(references(detail, web!.dependencies[0]!).map((r) => r.file), ['a.ts'])
  assert.deepEqual(references(undefined, web!.dependencies[0]!), [])
})

test('finds the package a line imports', () => {
  assert.equal(importedPackage("import { z } from 'zod'"), 'zod')
  assert.equal(importedPackage('const x = require("@scope/name/sub")'), '@scope/name')
  assert.equal(importedPackage("await import('next/link')"), 'next')
  assert.equal(importedPackage("import 'server-only'"), 'server-only')
  for (const line of ["from './local'", "from 'node:fs'", "from '#internal'", 'const from = 1', "from '@scope'"]) {
    assert.equal(importedPackage(line), undefined, line)
  }
})
