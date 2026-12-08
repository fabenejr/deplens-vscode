import type { DeprecatedItem, DriftItem, DuplicateItem, Overview, PackageDetail, PeerIssue, UndeclaredItem } from './api-types.ts'
import type { Session } from './server.ts'

export interface Snapshot {
  overview: Overview
  drift: DriftItem[]
  duplicates: DuplicateItem[]
  peers: PeerIssue[]
  deprecated: DeprecatedItem[]
  undeclared: UndeclaredItem[]
}

async function get<T>({ origin, token }: Session, path: string): Promise<T> {
  const response = await fetch(`${origin}/api/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
    // A redirect would take the token somewhere else.
    redirect: 'error',
    signal: AbortSignal.timeout(35_000),
  })
  const body = (await response.json()) as T & { error?: string }
  if (!response.ok) throw new Error(body.error ?? `deplens answered ${response.status}.`)
  return body
}

export async function snapshot(session: Session): Promise<Snapshot> {
  const [overview, drift, duplicates, peers, deprecated, undeclared] = await Promise.all([
    get<Overview>(session, 'overview'),
    get<DriftItem[]>(session, 'drift'),
    get<DuplicateItem[]>(session, 'duplicates'),
    get<PeerIssue[]>(session, 'peers'),
    get<DeprecatedItem[]>(session, 'deprecated'),
    get<UndeclaredItem[]>(session, 'undeclared'),
  ])
  return { overview, drift, duplicates, peers, deprecated, undeclared }
}

export function packageDetail(session: Session, name: string): Promise<PackageDetail> {
  return get<PackageDetail>(session, `package?${new URLSearchParams({ name }).toString()}`)
}
