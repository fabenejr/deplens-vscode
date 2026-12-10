import type { PlanRequest, VulnerabilityReport, VulnerableItem } from './api-types.ts'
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
  change?: 'align' | 'update' | false
  /** Ready-made plans to offer before the other changes, best first. */
  plans?: SuggestedPlan[]
  /** The advisory a diagnostic links to. */
  link?: { id: string; url: string }
}

export interface SuggestedPlan {
  label: string
  detail: string
  request: PlanRequest
}

export interface Group {
  title: string
  problems: Problem[]
}

/** Turns what the API answered into what the editor shows. */
export function groupProblems({ overview, drift, duplicates, peers, deprecated, undeclared, vulnerabilities }: Snapshot): Group[] {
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
      title: 'Vulnerable packages',
      problems: (vulnerabilities?.items ?? []).map((item) => vulnerable(item, declaredIn, overview.capabilities.operations.includes('update'))),
    },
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

const SEVERE = new Set(['critical', 'high'])

/** One vulnerable installed version: marked where it, or what brings it in, is declared. */
function vulnerable(
  item: VulnerableItem,
  declaredIn: (workspaces: string[], dependency: string, message: string) => Location[],
  canUpdate: boolean,
): Problem {
  const label = `${item.name}@${item.version}`
  const ids = item.advisories.map((a) => a.aliases.find((x) => x.startsWith('CVE-')) ?? a.id)
  const fix = item.fixed ? (item.fixesAll ? `fixed in ${item.fixed}` : `${item.fixed} fixes some, not all`) : 'no fixed version known'
  const summary = `${label} has ${item.advisories.length === 1 ? 'a known vulnerability' : `${item.advisories.length} known vulnerabilities`} (${item.severity}: ${ids.slice(0, 3).join(', ')}${ids.length > 3 ? ', …' : ''}); ${fix}.`
  const detail = [
    ...item.advisories.map((a) => {
      const aliases = a.aliases.length > 0 ? ` (${a.aliases.join(', ')})` : ''
      return `${a.severity} ${a.id}${aliases}: ${a.summary}${a.fixed ? ` Fixed in ${a.fixed}.` : ''}`
    }),
    `Used by ${item.workspaces.join(', ') || 'no workspace'}.`,
    ...(item.direct || item.via.length === 0 ? [] : [`Brought in by ${item.via.join(', ')}.`]),
  ].join('\n')

  const plans: SuggestedPlan[] = []
  if (item.fix) {
    plans.push({ label: `Update ${item.name} to ${item.fix.spec ?? 'the fixed version'}`, detail: `The first version without these advisories: ${fix}`, request: item.fix })
  }
  if (!item.direct && canUpdate) {
    for (const via of item.via) {
      plans.push({ label: `Update ${via} to its latest version`, detail: `${via} brings in ${label}`, request: { kind: 'update', package: via } })
    }
  }
  const locations = item.direct
    ? declaredIn(item.workspaces, item.name, summary)
    : item.via.flatMap((via) => declaredIn(item.workspaces, via, `${via} brings in ${summary}`))
  const worst = item.advisories[0]
  return {
    title: item.name,
    description: `${item.version} · ${item.severity}${item.fixed ? ` · fixed in ${item.fixed}` : ''}`,
    detail,
    packageName: item.name,
    severity: SEVERE.has(item.severity) ? 'warning' : 'information',
    locations,
    change: plans.length > 0 ? 'update' : false,
    plans,
    link: worst ? { id: worst.aliases.find((x) => x.startsWith('CVE-')) ?? worst.id, url: worst.url } : undefined,
  }
}

/** Says when vulnerabilities could not be checked, so no news is not read as good news. */
export function vulnerabilityNotice(report: VulnerabilityReport | undefined): string | undefined {
  if (!report) return undefined
  const from = report.source === 'snyk' ? 'Snyk' : 'OSV.dev'
  switch (report.status) {
    case 'checking':
      return `Checking ${from} for known vulnerabilities…`
    case 'offline':
      return `Vulnerabilities not checked: ${from} could not be reached.`
    case 'error':
      return `Vulnerabilities not checked: ${report.error ?? 'the check failed'}.`
    case 'partial':
      return `${report.unchecked} package versions were not checked for vulnerabilities.`
    default:
      return undefined
  }
}
