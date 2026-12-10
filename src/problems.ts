import type { Snapshot } from './client.ts'

export interface Location {
  /** Relative to the repository root, with forward slashes. */
  file: string
  /** The dependency declared there; the line is looked up in the file. */
  dependency?: string
  /** 1-based, when deplens knows it. */
  line?: number
  message: string
}

export interface Problem {
  title: string
  description: string
  detail: string
  packageName: string
  severity: 'warning' | 'information'
  locations: Location[]
  /** The change to offer first; false when there is none to plan. */
  change?: 'align' | false
}

export interface Group {
  title: string
  problems: Problem[]
}

/** Turns what the API answered into what the editor shows. */
export function groupProblems({ overview, drift, duplicates, peers, deprecated, undeclared }: Snapshot): Group[] {
  // Only package.json declarations can be located so far.
  const manifests = new Map<string, string>()
  if (overview.ecosystem.manifest === 'package.json') {
    for (const ws of overview.workspaces) {
      const dir = !ws.path || ws.path === '.' ? '' : `${ws.path}/`
      manifests.set(ws.label, `${dir}package.json`)
    }
  }
  const declaredIn = (workspaces: string[], dependency: string, message: string): Location[] =>
    workspaces.flatMap((ws) => {
      const file = manifests.get(ws)
      return file ? [{ file, dependency, message }] : []
    })

  const groups: Group[] = [
    {
      title: 'Version drift',
      problems: drift.map((item) => ({
        title: item.name,
        description: item.versions.join(', '),
        detail: item.usages.map((u) => `${u.workspace}: ${u.version}`).join('\n'),
        packageName: item.name,
        severity: 'warning',
        change: 'align',
        locations: item.usages.flatMap((u) =>
          declaredIn([u.workspace], item.name, `${item.name} ${u.version} here; workspaces use ${item.versions.join(' and ')}.`),
        ),
      })),
    },
    {
      title: 'Peer dependencies',
      problems: peers.map((issue) => {
        const found = issue.kind === 'missing' ? 'which is missing' : `found ${issue.found}`
        const message = `${issue.package} needs ${issue.optional ? 'optional ' : ''}peer ${issue.peer} ${issue.range}, ${found}.`
        return {
          title: issue.package,
          description: `${issue.peer} ${issue.range}`,
          detail: message,
          packageName: issue.name,
          severity: issue.optional ? 'information' : 'warning',
          locations: declaredIn(issue.dependents, issue.name, message),
        }
      }),
    },
    {
      title: 'Deprecated',
      problems: deprecated.map((item) => ({
        title: item.name,
        description: item.version,
        detail: item.message,
        packageName: item.name,
        severity: 'warning',
        locations: declaredIn(item.dependents, item.name, `${item.name}@${item.version} is deprecated: ${item.message}`),
      })),
    },
    {
      title: 'Undeclared imports',
      problems: undeclared.map((item) => {
        const message = `${item.package} is imported but ${item.workspace} does not declare it.`
        return {
          title: item.package,
          description: item.workspace,
          detail: message,
          packageName: item.package,
          severity: 'warning',
          locations: [{ file: item.file, line: item.line, message }],
          // Nothing declares it, so there is no range to change.
          change: false,
        }
      }),
    },
    {
      title: 'Several versions',
      problems: duplicates.map((item) => ({
        title: item.name,
        description: item.versions.map((v) => v.version).join(', '),
        detail: overview.ecosystem.duplicateNote ?? `${item.name} is installed ${item.versions.length} times.`,
        packageName: item.name,
        severity: 'information',
        locations: [],
      })),
    },
  ]
  return groups.filter((group) => group.problems.length > 0)
}
