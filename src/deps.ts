import type { CodeRef, EdgeRef, Overview, PackageDetail } from './api-types.ts'
import type { Group, Problem, SuggestedPlan } from './problems.ts'

/** A dependency one workspace declares. */
export interface Dependency {
  /** The name of the workspace that declares it. */
  workspace: string
  /** The key in the manifest, which differs from `packageName` for an alias. */
  key: string
  packageName: string
  version: string
  specifier: string
  kind: EdgeRef['kind']
  /** What is wrong with it, a few words each. */
  notes: string[]
  warning: boolean
  /** The change to offer first. */
  change?: Problem['change']
  /** Ready-made plans, such as the update that fixes a vulnerability. */
  plans?: SuggestedPlan[]
}

export interface Workspace {
  name: string
  /** Its package.json in the repository; empty for the other ecosystems. */
  manifest: string
  dependencies: Dependency[]
}

/** Every direct dependency by workspace, with what is wrong with each. */
export function workspaces(overview: Overview, details: PackageDetail[], groups: Group[]): Workspace[] {
  const node = overview.ecosystem.manifest === 'package.json'
  const found = new Map<string, Workspace>(
    overview.workspaces.map((ws) => {
      const dir = !ws.path || ws.path === '.' ? '' : `${ws.path}/`
      return [ws.id, { name: ws.label, manifest: node ? `${dir}package.json` : '', dependencies: [] }]
    }),
  )

  for (const detail of details) {
    for (const edge of detail.dependents) {
      const workspace = found.get(edge.from)
      if (!workspace) continue
      const key = edge.alias ?? detail.name
      const dependency: Dependency = {
        workspace: workspace.name,
        key,
        packageName: detail.name,
        version: detail.nodes[edge.to]?.version ?? '',
        specifier: edge.specifier ?? '',
        kind: edge.kind,
        notes: [],
        warning: false,
      }
      for (const group of groups) {
        for (const problem of group.problems) {
          // Several versions has no place in a manifest, so it goes by name.
          const here =
            problem.locations.length === 0
              ? problem.packageName === detail.name
              : problem.locations.some((l) => l.file === workspace.manifest && l.dependency === key)
          if (!here) continue
          const note = noteOf(group.title, problem, key)
          if (!dependency.notes.includes(note)) dependency.notes.push(note)
          if (problem.severity === 'warning') dependency.warning = true
          if (problem.change) dependency.change = problem.change
          if (problem.plans?.length) dependency.plans = [...(dependency.plans ?? []), ...problem.plans]
        }
      }
      // Drift already says which versions there are.
      if (dependency.notes.some((n) => n.startsWith('drift'))) {
        dependency.notes = dependency.notes.filter((n) => !n.startsWith('also installed'))
      }
      workspace.dependencies.push(dependency)
    }
  }

  const result = [...found.values()].filter((ws) => ws.dependencies.length > 0)
  for (const ws of result) ws.dependencies.sort((a, b) => a.key.localeCompare(b.key))
  return result
}

function noteOf(group: string, { title, description }: Problem, key: string): string {
  if (group === 'Vulnerable packages') {
    const [version, severity] = description.split(' · ')
    return title === key ? `vulnerable (${severity})` : `brings in vulnerable ${title}@${version} (${severity})`
  }
  if (group === 'Version drift') return `drift: ${description}`
  // The range is long; the hover and the Problems view have it.
  if (group === 'Peer dependencies') return `unmet peer ${description.split(' ')[0]}`
  if (group === 'Deprecated') return 'deprecated'
  if (group === 'Several versions') return `also installed: ${description}`
  return group.toLowerCase()
}

/** The imports of a dependency in the workspace that declares it. */
export function references(detail: PackageDetail | undefined, { workspace, version }: Dependency): CodeRef[] {
  return (detail?.usage?.references ?? []).filter((r) => r.workspace === workspace && r.version === version)
}

/** The text shown at the end of a dependency's line in a manifest. */
export function annotation({ version, notes, warning }: Dependency): string {
  return [`${warning ? '⚠ ' : ''}${version}`, ...notes].join(' · ')
}

/** The package a line of JavaScript or TypeScript imports, if it imports one. */
export function importedPackage(line: string): string | undefined {
  const specifier = /(?:\bfrom\s*|\brequire\(\s*|\bimport\(\s*|^\s*import\s+)(['"])([^'"\s]+)\1/.exec(line)?.[2]
  // Relative paths, subpath imports and "node:fs" are not packages.
  if (!specifier || /^[./#]/.test(specifier) || specifier.includes(':')) return undefined
  const parts = specifier.split('/')
  return specifier.startsWith('@') ? (parts[1] ? `${parts[0]}/${parts[1]}` : undefined) : parts[0]
}
