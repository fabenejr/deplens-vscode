import type { PackageDetail } from './api-types.ts'

const MAX_CHAINS = 8

/** One line per chain: "workspace → dependency@version → …". */
export function whyChains({ chains, nodes, truncated }: PackageDetail): string[] {
  const label = (id: string) => nodes[id]?.label ?? id
  const lines = chains.slice(0, MAX_CHAINS).map((chain) => [label(chain.workspace), ...chain.hops.map((hop) => label(hop.to))].join(' → '))
  const more = chains.length - lines.length
  if (more > 0 || truncated) lines.push(more > 0 ? `… ${more} more` : '… more')
  return lines
}
