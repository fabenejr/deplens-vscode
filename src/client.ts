import type {
  AIReport,
  ApplyResult,
  DeprecatedItem,
  DriftItem,
  DuplicateItem,
  ExplainAIRequest,
  Explanation,
  InstalledPackage,
  Overview,
  PackageDetail,
  PeerIssue,
  Plan,
  PlanRequest,
  UndeclaredItem,
  VulnerabilityReport,
} from './api-types.ts'
import type { Session } from './server.ts'

export interface Snapshot {
  overview: Overview
  drift: DriftItem[]
  duplicates: DuplicateItem[]
  peers: PeerIssue[]
  deprecated: DeprecatedItem[]
  undeclared: UndeclaredItem[]
  /** Absent when this deplens is older than the vulnerability check. */
  vulnerabilities?: VulnerabilityReport
}

// Longer than the server takes to resolve a plan or to gather an explanation.
const WRITE_TIMEOUT_MS = 290_000

async function send<T>({ origin, token }: Session, path: string, init: RequestInit, headers?: Record<string, string>): Promise<T> {
  const response = await fetch(`${origin}/api/${path}`, {
    ...init,
    headers: { ...headers, Authorization: `Bearer ${token}` },
    // A redirect would take the token somewhere else.
    redirect: 'error',
  })
  const body = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new Error(body.error ?? `deplens answered ${response.status}.`)
  return body
}

function get<T>(session: Session, path: string): Promise<T> {
  return send<T>(session, path, { signal: AbortSignal.timeout(35_000) })
}

function post<T>(session: Session, path: string, body: object, cancel?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(WRITE_TIMEOUT_MS)
  return send<T>(
    session,
    path,
    { method: 'POST', body: JSON.stringify(body), signal: cancel ? AbortSignal.any([cancel, timeout]) : timeout },
    // deplens refuses a write that does not come from its own origin.
    { 'Content-Type': 'application/json', Origin: session.origin },
  )
}

export async function snapshot(session: Session): Promise<Snapshot> {
  const [overview, drift, duplicates, peers, deprecated, undeclared, vulnerabilities] = await Promise.all([
    get<Overview>(session, 'overview'),
    get<DriftItem[]>(session, 'drift'),
    get<DuplicateItem[]>(session, 'duplicates'),
    get<PeerIssue[]>(session, 'peers'),
    get<DeprecatedItem[]>(session, 'deprecated'),
    get<UndeclaredItem[]>(session, 'undeclared'),
    // deplens waits up to 20 s for a check that runs; an older one has no such endpoint.
    get<VulnerabilityReport>(session, 'vulnerabilities').catch(() => undefined),
  ])
  return { overview, drift, duplicates, peers, deprecated, undeclared, vulnerabilities }
}

export function packageDetail(session: Session, name: string): Promise<PackageDetail> {
  return get<PackageDetail>(session, `package?${new URLSearchParams({ name }).toString()}`)
}

export function overview(session: Session): Promise<Overview> {
  return get<Overview>(session, 'overview')
}

export function installedPackages(session: Session): Promise<InstalledPackage[]> {
  return get<InstalledPackage[]>(session, 'packages')
}

/** Simulates a change; the repository is not written. */
export function createPlan(session: Session, request: PlanRequest, cancel?: AbortSignal): Promise<Plan> {
  return post<Plan>(session, 'plans', request, cancel)
}

/** Commits a plan on a new branch. */
export function applyPlan(session: Session, id: string): Promise<ApplyResult> {
  return post<ApplyResult>(session, `plans/${encodeURIComponent(id)}/apply`, {})
}

/** Gathers the evidence for one package of a plan; nothing goes to the AI provider. */
export function explain(session: Session, id: string, name: string, cancel?: AbortSignal): Promise<Explanation> {
  return post<Explanation>(session, `plans/${encodeURIComponent(id)}/explain`, { package: name }, cancel)
}

/** Sends the payload with that hash to the AI provider. */
export function explainAI(session: Session, id: string, request: ExplainAIRequest, cancel?: AbortSignal): Promise<AIReport> {
  return post<AIReport>(session, `plans/${encodeURIComponent(id)}/explain/ai`, request, cancel)
}
